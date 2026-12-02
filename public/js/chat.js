// The chat view: an empty start screen with a big box, or a conversation.
import { $, $$, esc, api, settings, chats, uid, buildRequest, slimResult, listOf, toast, store } from './core.js';
import { icon } from './icons.js';
import { renderResult, resultSummary } from './results.js';
import { listen, isListening, voiceSupported, translate } from './voice.js';
import { suggestNames, recentNames } from './names.js';
import { detectRefine, applyRefine } from './refine.js';

const MODES = {
  auto: { label: 'Auto', icon: 'sparkle', hint: 'Picks answers, videos or links from your words' },
  answers: { label: 'Answers', icon: 'fileText', hint: 'Facts and sentences from web pages' },
  videos: { label: 'Videos', icon: 'video', hint: 'Videos from several sites. Say “YouTube” for YouTube only' },
  links: { label: 'Links', icon: 'link', hint: 'Every link on pages, sorted by type' },
  watch: { label: 'Watch online', icon: 'tv', hint: 'Episodes and films: pages with a player, and videos' },
  news: { label: 'News', icon: 'newspaper', hint: 'Latest stories in Bangla and English, same story grouped' },
  images: { label: 'Pictures', icon: 'image', hint: 'A grid of pictures you can download' },
  compare: { label: 'Compare', icon: 'scale', hint: 'Type “A vs B” to see them side by side' }
};
const PLACEHOLDER = { auto: 'Ask for anything: answers, videos, news or pictures', answers: 'e.g. Galaxy S24 Ultra price in Bangladesh', videos: 'e.g. Sajek Valley travel video', links: 'e.g. pdf links, or paste a page under Links', watch: 'e.g. Naruto Shippuden episode 112', news: 'e.g. Bangladesh cricket news', images: 'e.g. Sajek Valley photos', compare: 'e.g. Messi vs Ronaldo' };
const SUGGEST = [
  { q: 'Sajek Valley travel video', t: 'Travel videos', d: 'Sajek Valley trips from several sites', ic: 'video', c: 'c1' },
  { q: 'Galaxy S24 Ultra battery capacity', t: 'Quick facts', d: 'Phone specs read from web pages', ic: 'fileText', c: 'c2' },
  { q: 'how to draw a cat YouTube', t: 'Learn something', d: 'Step by step drawing videos', ic: 'bookOpen', c: 'c3' },
  { q: 'Galaxy S24 Ultra price in Bangladesh', t: 'Prices', d: 'What shops are asking right now', ic: 'tag', c: 'c4' },
  { q: 'Naruto Shippuden episode 112', t: 'Watch an episode', d: 'Pages with a player for that episode', ic: 'tv', c: 'c1' },
  { q: 'Messi vs Ronaldo', t: 'Compare', d: 'Two side by side in one table', ic: 'scale', c: 'c2' },
  { q: 'Bangladesh cricket news', t: 'News', d: 'Latest stories, the same story grouped', ic: 'newspaper', c: 'c3' },
  { q: 'Sajek Valley photos', t: 'Pictures', d: 'A grid you can download from', ic: 'image', c: 'c4' }
];
const ROTATE = ['Ask for anything: answers, videos, news or pictures', 'Try “Naruto Shippuden episode 112”', 'Try “Messi vs Ronaldo”', 'After a search, type “only 2025” or “newest first”', 'Try “Sajek Valley travel video”', 'Type / for shortcuts like /video or /links', 'Try “Galaxy S24 Ultra price in Bangladesh”', 'Speak in Bangla or English'];
const STAGES = ['Searching the web', 'Reading pages', 'Picking the best parts'];
const COMMANDS = [
  { cmd: '/auto', label: 'Auto', hint: 'Pick answers, videos or links from your words', icon: 'sparkle', mode: 'auto' },
  { cmd: '/answers', label: 'Answers', hint: 'Facts and sentences from pages', icon: 'fileText', mode: 'answers' },
  { cmd: '/video', label: 'Videos', hint: 'Videos from several sites', icon: 'video', mode: 'videos' },
  { cmd: '/links', label: 'Links', hint: 'Every link on pages, sorted by type', icon: 'link', mode: 'links' },
  { cmd: '/episode', label: 'Watch online', hint: 'Episodes and films with a player', icon: 'tv', mode: 'watch' },
  { cmd: '/news', label: 'News', hint: 'Latest stories, same story grouped', icon: 'newspaper', mode: 'news' },
  { cmd: '/images', label: 'Pictures', hint: 'A grid of pictures to download', icon: 'image', mode: 'images' },
  { cmd: '/compare', label: 'Compare', hint: 'Type A vs B after it', icon: 'scale', mode: 'compare' },
  { cmd: '/bulk', label: 'Bulk search', hint: 'Many searches or links into one file', icon: 'list', hash: '#/bulk' },
  { cmd: '/table', label: 'Get tables', hint: 'Paste a page link after it', icon: 'database', go: 'table' },
  { cmd: '/preview', label: 'Preview a page', hint: 'Paste a page link after it', icon: 'globe', go: 'preview' },
  { cmd: '/watch', label: 'Watch a page or price', hint: 'Paste a page link after it', icon: 'clock', go: 'watch' },
  { cmd: '/saved', label: 'Saved', hint: 'Open what you saved', icon: 'star', hash: '#/saved' },
  { cmd: '/teach', label: 'Teach', hint: 'Open the Teach page', icon: 'graduation', hash: '#/teach' },
  { cmd: '/settings', label: 'Settings', hint: 'Open Settings', icon: 'settings', hash: '#/settings/general' }
];
const ALIASES = { '/watchonline': '/episode', '/movie': '/episode', '/film': '/episode', '/image': '/images', '/pictures': '/images', '/photos': '/images', '/vs': '/compare', '/videos': '/video', '/v': '/video', '/a': '/answers', '/answer': '/answers', '/l': '/links', '/link': '/links', '/tables': '/table', '/t': '/table' };
let rotTimer = null;

function greeting() {
  const h = new Date().getHours();
  const part = h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const n = (settings.get('name') || '').trim();
  return n ? `${part}, ${n}` : part;
}
function wordsIn(text) { return esc(text).split(' ').map((w, i) => `<span class="w" style="--i:${i}">${w}</span>`).join(' '); }

let chat = null;        // the open conversation
let running = null;     // AbortController while a search runs
let opts = null;        // options for this conversation (start from your defaults)
let hooksRef = {};

function defaults() {
  const s = settings.all();
  return { mode: s.mode, count: s.count, maxPages: s.maxPages, sources: s.sources.slice(), length: s.length, since: s.since, lang: s.lang, linkType: s.linkType, sameSite: s.sameSite, sites: '', blockSites: '', mustWords: '', excludeWords: '', urls: '', names: [], exact: false };
}

export function mountChat(main, chatId, hooks = {}) {
  hooksRef = hooks;
  if (running) { running.abort(); running = null; }
  chat = chatId ? chats.get(chatId) : null;
  if (chatId && !chat) { location.hash = '#/'; return; }
  opts = { ...defaults(), ...((chat && chat.opts) || {}) };
  main.innerHTML = `<div class="chat ${chat ? 'has-turns' : 'empty'}">
      <div class="thread" id="thread"></div>
      <div class="dock">
        <div class="hello"><span class="hello-mark">${icon('logo')}</span><h1>${wordsIn(greeting())}</h1><p>What do you want to find today?</p></div>
        ${composerHtml()}
        <div class="suggest" id="suggest">${SUGGEST.map((s, i) => `<button type="button" class="sug ${s.c}" style="--i:${i}" data-q="${esc(s.q)}"><span class="sug-ic">${icon(s.ic)}</span><span class="sug-text"><b>${esc(s.t)}</b><small>${esc(s.d)}</small></span>${icon('arrowUp', 'sug-go')}</button>`).join('')}</div>
        <p class="foot-note">Searches public web pages. Pages that ask bots to stay away are skipped.</p>
      </div>
    </div>`;
  wireComposer(main);
  $$('.sug', main).forEach((b) => (b.onclick = () => { const q = $('#q'); q.value = b.dataset.q; autosize(q); q.focus(); q.classList.remove('flash'); void q.offsetWidth; q.classList.add('flash'); }));
  startRotate();
  const pre = sessionStorage.getItem('ws2.prefill');
  if (pre && !chat) { sessionStorage.removeItem('ws2.prefill'); const q = $('#q'); q.value = pre; autosize(q); }
  if (chat) chat.turns.forEach((t) => drawTurn(t, false));
  scrollDown(false);
  setTimeout(() => $('#q') && $('#q').focus(), 50);
}

function startRotate() {
  clearInterval(rotTimer);
  if (chat || opts.mode !== 'auto') return;
  let i = 0;
  rotTimer = setInterval(() => {
    const q = $('#q');
    if (!q || !document.body.contains(q)) { clearInterval(rotTimer); return; }
    if (q.value) return;
    if ($('.chat') && !$('.chat').classList.contains('empty')) { clearInterval(rotTimer); q.placeholder = PLACEHOLDER[opts.mode]; return; }
    i = (i + 1) % ROTATE.length;
    q.classList.add('ph-out');
    setTimeout(() => { q.placeholder = ROTATE[i]; q.classList.remove('ph-out'); }, 220);
  }, 3800);
}

// ---------- slash shortcuts ----------
function cmdMatches(v) {
  const m = v.match(/^\/(\S*)$/);
  if (!m) return [];
  const t = '/' + m[1].toLowerCase();
  return COMMANDS.filter((c) => c.cmd.startsWith(t) || c.label.toLowerCase().startsWith(m[1].toLowerCase()));
}
let cmdIndex = 0;
function drawCmdMenu() {
  const q = $('#q');
  const menu = $('#cmdMenu');
  if (!menu) return;
  const list = cmdMatches(q.value);
  if (!list.length) { menu.classList.remove('open'); return; }
  cmdIndex = Math.min(cmdIndex, list.length - 1);
  menu.innerHTML = list.map((c, i) => `<button type="button" role="option" class="${i === cmdIndex ? 'on' : ''}" data-cmd="${c.cmd}">${icon(c.icon)}<span><b>${c.cmd}</b><small>${esc(c.label)} · ${esc(c.hint)}</small></span></button>`).join('');
  menu.classList.add('open');
  $$('button', menu).forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); pickCmd(b.dataset.cmd); }));
}
function pickCmd(cmd) {
  const q = $('#q');
  const c = COMMANDS.find((x) => x.cmd === cmd);
  $('#cmdMenu').classList.remove('open');
  if (!c) return;
  if (c.mode) { setMode(c.mode); q.value = ''; autosize(q); toast(c.label + ' mode'); return; }
  if (c.hash) { q.value = ''; autosize(q); location.hash = c.hash; return; }
  q.value = c.cmd + ' '; autosize(q); q.focus();
}
// "/video sajek" → videos mode + "sajek". Returns true when the text was a command that is done.
function runCommand(text) {
  const m = text.match(/^(\/\w+)\s*([\s\S]*)$/);
  if (!m) return null;
  const cmd = ALIASES[m[1].toLowerCase()] || m[1].toLowerCase();
  const c = COMMANDS.find((x) => x.cmd === cmd);
  if (!c) return null;
  const rest = m[2].trim();
  if (c.mode) { setMode(c.mode); return rest ? { text: rest } : { done: true }; }
  if (c.hash) { location.hash = c.hash; return { done: true }; }
  if (c.go) {
    if (!/^https?:\/\/\S+$/i.test(rest)) { toast('Paste a full link after ' + c.cmd + ', like ' + c.cmd + ' https://example.com', 'err'); return { done: true, keep: true }; }
    if (c.go === 'watch') { sessionStorage.setItem('ws2.watchAdd', rest); location.hash = '#/watch'; }
    else if (hooksRef.onPreview) hooksRef.onPreview(rest, c.go === 'table' ? 'tables' : 'preview');
    return { done: true };
  }
  return null;
}

function composerHtml() {
  return `<form class="composer" id="composer" autocomplete="off">
    <div class="extra hidden" id="urlBox">
      <div class="extra-head">${icon('link')}<span>Read these pages directly</span><button type="button" class="icon-btn sm" data-close="urlBox" aria-label="Close">${icon('x')}</button></div>
      <textarea id="urls" class="input" rows="2" placeholder="https://example.com/page  (one per line)"></textarea>
    </div>
    <div class="tr-note hidden" id="trNote"></div>
    <div class="menu cmd-menu" id="cmdMenu" role="listbox" aria-label="Shortcuts"></div>
    <div class="name-row" id="nameRow" aria-live="polite"></div>
    <textarea id="q" rows="1" placeholder="${esc(PLACEHOLDER[opts.mode])}" aria-label="What do you want to find?"></textarea>
    <div class="c-bar">
      <div class="c-left">
        <div class="menu-wrap">
          <button type="button" class="pill-btn" id="modeBtn" aria-haspopup="menu">${icon(MODES[opts.mode].icon)}<span>${MODES[opts.mode].label}</span>${icon('chevronDown', 'chev')}</button>
          <div class="menu" id="modeMenu" role="menu">${Object.entries(MODES).map(([k, m]) => `<button type="button" role="menuitemradio" data-mode="${k}" class="${k === opts.mode ? 'on' : ''}">${icon(m.icon)}<span><b>${m.label}</b><small>${esc(m.hint)}</small></span>${icon('check', 'tick')}</button>`).join('')}</div>
        </div>
        <button type="button" class="icon-btn" id="optBtn" title="Options" aria-label="Options">${icon('sliders')}</button>
        <button type="button" class="icon-btn ${opts.exact ? 'on' : ''}" id="exactBtn" title="Exact name: keep only results with the full name" aria-pressed="${!!opts.exact}" aria-label="Exact name">${icon('target')}</button>
        <button type="button" class="icon-btn" id="urlBtn" title="Read pages you paste" aria-label="Read pages you paste">${icon('link')}</button>
        <button type="button" class="icon-btn ${settings.get('translate') ? 'on' : ''}" id="trBtn" title="Auto-translate (${settings.get('trDir') === 'bn-en' ? 'বাংলা → English' : 'English → বাংলা'})" aria-pressed="${settings.get('translate')}" aria-label="Auto-translate">${icon('languages')}</button>
      </div>
      <div class="c-right">
        <button type="button" class="icon-btn mic" id="micBtn" title="${voiceSupported ? 'Speak' : 'Voice works in Chrome and Edge'}" aria-label="Voice input">${icon('mic')}</button>
        <button type="submit" class="send" id="sendBtn" aria-label="Search" disabled>${icon('arrowUp')}</button>
      </div>
    </div>
    ${optionsPanel()}
  </form>`;
}

function seg(id, options, value) {
  return `<div class="seg" id="${id}" data-value="${esc(value)}" role="radiogroup">${options.map(([v, t]) => `<button type="button" role="radio" data-v="${esc(v)}" class="${String(value) === String(v) ? 'on' : ''}" aria-checked="${String(value) === String(v)}">${t}</button>`).join('')}</div>`;
}
function osec(ic, title, hint, body, id) {
  return `<section class="osec" ${id ? `id="${id}"` : ''}><div class="osec-head"><span class="osec-ic">${icon(ic)}</span><div><b>${title}</b>${hint ? `<small>${hint}</small>` : ''}</div></div><div class="osec-body">${body}</div></section>`;
}
const sw = (id, on, label) => `<label class="osw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="osw-track"><i></i></span><span class="osw-label">${label}</span></label>`;
function optionsPanel() {
  const o = opts;
  return `<div class="opt-panel hidden" id="optPanel" role="dialog" aria-modal="true" aria-labelledby="optTitle">
    <div class="opt-scrim" data-optclose></div>
    <div class="opt-sheet">
      <header class="opt-head">
        <button type="button" class="icon-btn" data-optclose aria-label="Back">${icon('arrowLeft')}</button>
        <div class="opt-title"><b id="optTitle">Search options</b><small>For this chat. Your defaults stay the same.</small></div>
        <span class="opt-changed" id="optChanged"></span>
      </header>
      <div class="opt-body">
        ${osec('user', 'Names', 'Keep only results about these people or things', `
          <input class="input" id="o-names" value="${esc((o.names || []).join(', '))}" placeholder="Lionel Messi, Shakib Al Hasan">
          ${sw('o-exact', o.exact, 'Exact name: the words together, in this order')}
          <p class="opt-hint">Small slips and Bangla spellings still match (Mesi, মেসি → Messi).</p>`)}
        ${osec('list', 'Results', '', `
          <div class="ofield"><span>How many</span>${seg('o-count', [['auto', 'Auto'], ['5', '5'], ['10', '10'], ['15', '15'], ['20', '20'], ['30', '30']], o.count)}</div>
          <div class="ofield"><span>Pages to read</span>${seg('o-pages', [[3, '3'], [4, '4'], [6, '6'], [8, '8'], [10, '10'], [12, '12']], o.maxPages)}</div>`)}
        ${osec('clock', 'Date', 'Leave out older pages, videos and news', seg('o-since', [['any', 'Any time'], ['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']], o.since))}
        ${osec('video', 'Videos', '', `
          <div class="ofield"><span>Length</span>${seg('o-length', [['any', 'Any'], ['short', 'Under 4 min'], ['medium', '4 to 20 min'], ['long', 'Over 20 min']], o.length)}</div>
          <div class="ofield"><span>Language</span>${seg('o-lang', [['any', 'Any'], ['en', 'English'], ['bn', 'Bangla']], o.lang)}</div>
          <div class="ofield"><span>Sources</span><div class="checks">${[['youtube', 'YouTube'], ['dailymotion', 'Dailymotion'], ['commons', 'Wikimedia Commons'], ['web', 'Other websites']].map(([v, t]) => `<label class="tchip"><input type="checkbox" value="${v}" ${o.sources.includes(v) ? 'checked' : ''}><span>${icon('check')}${t}</span></label>`).join('')}</div></div>`)}
        ${osec('link', 'Links', '', `
          <div class="ofield"><span>Type</span>${seg('o-linktype', [['auto', 'From my words'], ['all', 'All'], ['pdf', 'PDF'], ['document', 'Documents'], ['image', 'Images'], ['video', 'Videos'], ['audio', 'Audio'], ['download', 'Downloads'], ['page', 'Pages']], o.linkType)}</div>
          ${sw('o-same', o.sameSite, 'Only links inside the same site')}`)}
        ${osec('globe', 'Sites', '', `
          <label class="ofield"><span>Only these sites</span><input class="input" id="o-sites" value="${esc(o.sites)}" placeholder="gsmarena.com, daraz.com.bd"></label>
          <label class="ofield"><span>Block these sites</span><input class="input" id="o-block" value="${esc(o.blockSites || '')}" placeholder="pinterest.com, quora.com"></label>`)}
        ${osec('filter', 'Words', 'Tip: type -word in the box to leave a word out', `
          <label class="ofield"><span>Must include</span><input class="input" id="o-must" value="${esc(o.mustWords)}" placeholder="price, 256GB"></label>
          <label class="ofield"><span>Leave out</span><input class="input" id="o-exclude" value="${esc(o.excludeWords)}" placeholder="used, rumor"></label>`)}
      </div>
      <footer class="opt-foot">
        <button type="button" class="btn ghost sm" id="optReset">${icon('refresh')}<span>Reset</span></button>
        <button type="button" class="btn ghost sm" id="optDefault">${icon('star')}<span>Use as default</span></button>
        <button type="button" class="btn sm" data-optclose id="optDone">Done</button>
      </footer>
    </div>
  </div>`;
}

function readOpts() {
  const v = (id) => { const el = $('#' + id); return el.dataset.value != null ? el.dataset.value : el.value; };
  opts = {
    ...opts,
    count: v('o-count'), maxPages: Number(v('o-pages')), length: v('o-length'), since: v('o-since'), lang: v('o-lang'), linkType: v('o-linktype'),
    sources: $$('#optPanel .checks input').filter((c) => c.checked).map((c) => c.value),
    sites: v('o-sites'), blockSites: v('o-block'), mustWords: v('o-must'), excludeWords: v('o-exclude'), sameSite: $('#o-same').checked, urls: $('#urls').value,
    names: listOf(v('o-names')).slice(0, 5), exact: $('#o-exact').checked
  };
  const d = defaults();
  const n = ['count', 'maxPages', 'length', 'since', 'lang', 'linkType', 'sites', 'blockSites', 'mustWords', 'excludeWords'].filter((k) => String(opts[k]) !== String(d[k])).length
    + (opts.sameSite !== d.sameSite ? 1 : 0) + ((opts.names || []).length ? 1 : 0) + (opts.exact ? 1 : 0)
    + (opts.sources.slice().sort().join() !== d.sources.slice().sort().join() ? 1 : 0);
  $('#optBtn').classList.toggle('on', n > 0);
  const c = $('#optChanged');
  if (c) c.textContent = n ? `${n} changed` : '';
  const eb = $('#exactBtn');
  if (eb) { eb.classList.toggle('on', opts.exact); eb.setAttribute('aria-pressed', String(opts.exact)); }
  drawNameRow();
}

// ---------- the options sheet: open, close, phone back ----------
function optsOpen() { const p = $('#optPanel'); return p && !p.classList.contains('hidden'); }
function openOpts() {
  const p = $('#optPanel');
  if (!p || optsOpen()) return;
  closePops('optPanel');
  p.classList.remove('hidden');
  document.body.classList.add('sheet-open');
  history.pushState({ ...(history.state || {}), optSheet: true }, '');
  window.addEventListener('popstate', onOptPop);
  setTimeout(() => { const b = $('#optPanel .opt-head .icon-btn'); if (b) b.focus({ preventScroll: true }); }, 30);
}
function hideOpts() {
  const p = $('#optPanel');
  if (p) p.classList.add('hidden');
  document.body.classList.remove('sheet-open');
  window.removeEventListener('popstate', onOptPop);
  const b = $('#optBtn');
  if (b && document.activeElement && p && p.contains(document.activeElement)) b.focus({ preventScroll: true });
}
function closeOpts() {
  if (!optsOpen()) return;
  if (history.state && history.state.optSheet) history.back(); // popstate hides it
  else hideOpts();
}
function onOptPop() { if (optsOpen()) hideOpts(); }
function wireOpts() {
  const p = $('#optPanel');
  p.addEventListener('change', readOpts);
  p.addEventListener('input', readOpts);
  p.addEventListener('click', (e) => {
    e.stopPropagation();
    const segBtn = e.target.closest('.seg [data-v]');
    if (segBtn) {
      const g = segBtn.parentElement;
      g.dataset.value = segBtn.dataset.v;
      $$('[data-v]', g).forEach((x) => { x.classList.toggle('on', x === segBtn); x.setAttribute('aria-checked', String(x === segBtn)); });
      readOpts();
    }
    if (e.target.closest('[data-optclose]')) closeOpts();
  });
  p.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeOpts(); } });
  $('#optReset').onclick = () => {
    const mode = opts.mode;
    opts = { ...defaults(), mode };
    const scroll = $('#optPanel .opt-body').scrollTop;
    const wasOpen = optsOpen();
    $('#optPanel').outerHTML = optionsPanel();
    if (wasOpen) { $('#optPanel').classList.remove('hidden'); $('#optPanel .opt-body').scrollTop = scroll; }
    wireOpts();
    readOpts();
    toast('Options reset');
  };
  $('#optDefault').onclick = () => {
    readOpts();
    ['count', 'maxPages', 'length', 'since', 'lang', 'linkType', 'sameSite'].forEach((k) => settings.set(k, opts[k]));
    settings.set('sources', opts.sources);
    toast('Saved as your default');
    readOpts();
  };
}

// ---------- name tags ----------
function setNames(list) {
  const f = $('#o-names');
  if (f) f.value = [...new Set(list)].slice(0, 5).join(', ');
  readOpts();
}
function setExact(on) {
  const c = $('#o-exact');
  if (c) c.checked = on;
  readOpts();
}
function drawNameRow() {
  const row = $('#nameRow');
  if (!row || !opts) return;
  const q = $('#q');
  const pinned = opts.names || [];
  const sug = suggestNames(q ? q.value : '', pinned);
  const parts = pinned.map((n) => `<span class="ntag">${icon('user')}<span>${esc(n)}</span><button type="button" data-unpin="${esc(n)}" title="Remove" aria-label="Remove ${esc(n)}">${icon('x')}</button></span>`);
  if (opts.exact) parts.push(`<span class="ntag exact">${icon('target')}<span>Exact name${pinned.length ? '' : ' from your words'}</span><button type="button" data-exact-off title="Turn off" aria-label="Turn off exact name">${icon('x')}</button></span>`);
  sug.forEach((n) => parts.push(`<button type="button" class="nsug" data-pin="${esc(n)}" title="Keep only results about ${esc(n)}">${icon('plus')}<span>${esc(n)}</span></button>`));
  row.innerHTML = parts.join('');
  row.classList.toggle('on', parts.length > 0);
  const keepFocus = (e) => e.preventDefault();
  $$('[data-pin]', row).forEach((b) => { b.onmousedown = keepFocus; b.onclick = () => { recentNames.add(b.dataset.pin); setNames([...pinned, b.dataset.pin]); toast('Only results about ' + b.dataset.pin); }; });
  $$('[data-unpin]', row).forEach((b) => { b.onmousedown = keepFocus; b.onclick = () => setNames(pinned.filter((x) => x !== b.dataset.unpin)); });
  $$('[data-exact-off]', row).forEach((b) => { b.onmousedown = keepFocus; b.onclick = () => setExact(false); });
}

function autosize(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 220) + 'px'; updateSend(); if (t.id === 'q') drawNameRow(); }
function updateSend() {
  const btn = $('#sendBtn');
  if (!btn) return;
  if (running) { btn.disabled = false; btn.classList.add('stop'); btn.innerHTML = icon('stop'); btn.setAttribute('aria-label', 'Stop'); return; }
  btn.classList.remove('stop'); btn.innerHTML = icon('arrowUp'); btn.setAttribute('aria-label', 'Search');
  btn.disabled = !($('#q').value.trim() || $('#urls').value.trim());
}

function closePops(except) {
  if (except !== 'modeMenu') { const m = $('#modeMenu'); if (m) m.classList.remove('open'); }
  if (except !== 'optPanel') closeOpts();
}

function wireComposer(root) {
  const q = $('#q', root);
  // the options sheet lives on <body> so nothing above it can clip it
  const panel = $('#optPanel', root);
  dropSheets(panel);
  document.body.appendChild(panel);
  q.addEventListener('input', () => { autosize(q); $('#trNote').classList.add('hidden'); delete q.dataset.keep; cmdIndex = 0; drawCmdMenu(); });
  q.addEventListener('blur', () => setTimeout(() => $('#cmdMenu') && $('#cmdMenu').classList.remove('open'), 120));
  q.addEventListener('keydown', (e) => {
    const menuOpen = $('#cmdMenu').classList.contains('open');
    if (menuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const n = cmdMatches(q.value).length;
      cmdIndex = (cmdIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      drawCmdMenu();
      return;
    }
    if (menuOpen && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
      e.preventDefault();
      const c = cmdMatches(q.value)[cmdIndex];
      if (c) pickCmd(c.cmd);
      return;
    }
    if (menuOpen && e.key === 'Escape') { $('#cmdMenu').classList.remove('open'); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && settings.get('sendOnEnter')) { e.preventDefault(); $('#composer').requestSubmit(); }
  });
  $('#urls').addEventListener('input', updateSend);
  $('#modeBtn').onclick = (e) => { e.stopPropagation(); closePops('modeMenu'); $('#modeMenu').classList.toggle('open'); };
  $$('#modeMenu [data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  $('#optBtn').onclick = (e) => { e.stopPropagation(); if (optsOpen()) closeOpts(); else openOpts(); };
  $('#exactBtn').onclick = () => { setExact(!opts.exact); toast(opts.exact ? 'Exact name on: only results with the full name' : 'Exact name off'); };
  $('#urlBtn').onclick = () => { const b = $('#urlBox'); b.classList.toggle('hidden'); if (!b.classList.contains('hidden')) $('#urls').focus(); $('#urlBtn').classList.toggle('on', !b.classList.contains('hidden')); };
  $$('#composer > .extra [data-close]', root).forEach((b) => (b.onclick = () => { $('#' + b.dataset.close).classList.add('hidden'); if (b.dataset.close === 'urlBox') $('#urlBtn').classList.toggle('on', !!$('#urls').value.trim()); }));
  wireOpts();
  $('#trBtn').onclick = async () => {
    const on = !settings.get('translate');
    settings.set('translate', on);
    $('#trBtn').classList.toggle('on', on);
    $('#trBtn').setAttribute('aria-pressed', on);
    toast(on ? 'Auto-translate on: ' + (settings.get('trDir') === 'bn-en' ? 'বাংলা → English' : 'English → বাংলা') : 'Auto-translate off');
    if (on && q.value.trim()) await translateBox();
  };
  $('#micBtn').onclick = voice;
  $('#composer').addEventListener('submit', (e) => { e.preventDefault(); if (running) { running.abort(); return; } send(); });
  document.addEventListener('click', onDocClick);
  updateSend();
  drawNameRow();
}
function dropSheets(keep) { $$('body > .opt-panel').forEach((x) => { if (x !== keep) x.parentNode.removeChild(x); }); }
function onDocClick(e) {
  if (!document.body.contains($('#composer'))) { document.removeEventListener('click', onDocClick); window.removeEventListener('popstate', onOptPop); document.body.classList.remove('sheet-open'); dropSheets(null); return; }
  if (!e.target.closest('.menu-wrap')) $('#modeMenu').classList.remove('open');
}

function setMode(m) {
  opts.mode = m;
  $('#modeBtn').innerHTML = `${icon(MODES[m].icon)}<span>${MODES[m].label}</span>${icon('chevronDown', 'chev')}`;
  $$('#modeMenu [data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  $('#modeMenu').classList.remove('open');
  clearInterval(rotTimer);
  $('#q').placeholder = PLACEHOLDER[m];
  if (m === 'links') { $('#urlBox').classList.remove('hidden'); $('#urlBtn').classList.add('on'); }
  $('#q').focus();
}

async function voice() {
  const btn = $('#micBtn');
  if (isListening()) { listen(); return; }
  if (!voiceSupported) { toast('Voice input works in Chrome and Edge.', 'err'); return; }
  const q = $('#q');
  const before = q.value;
  btn.classList.add('live');
  q.placeholder = settings.get('voiceLang').startsWith('bn') ? 'বলুন… (Listening)' : 'Listening…';
  try {
    const text = await listen((t) => { q.value = (before ? before + ' ' : '') + t; autosize(q); });
    if (text) {
      q.value = (before ? before + ' ' : '') + text;
      autosize(q);
      if (settings.get('translate')) await translateBox();
      // only searches by itself when you switched that on in Settings
      if (settings.get('voiceAutoSend') && q.value.trim()) $('#composer').requestSubmit();
      else q.focus();
    }
  } catch (err) {
    toast(err.message, 'err');
  } finally {
    btn.classList.remove('live');
    q.placeholder = PLACEHOLDER[opts.mode];
  }
}

async function translateBox() {
  const q = $('#q');
  const orig = q.value.trim();
  if (!orig) return;
  const note = $('#trNote');
  note.classList.remove('hidden');
  note.innerHTML = `${icon('languages')}<span>Translating…</span>`;
  try {
    const r = await translate(orig);
    if (!r) { note.classList.add('hidden'); return; }
    q.value = r.text;
    autosize(q);
    note.innerHTML = `${icon('languages')}<span>Translated from “${esc(orig)}”</span><button type="button" class="link-btn" id="trUndo">Use original</button>`;
    $('#trUndo').onclick = () => { q.value = orig; q.dataset.keep = '1'; autosize(q); note.classList.add('hidden'); q.focus(); };
  } catch (err) {
    note.innerHTML = `${icon('alert')}<span>${esc(err.message)}</span>`;
  }
}

// ---------- sending ----------
async function send(over = {}) {
  const q = $('#q');
  readOpts();
  if (!over.text) {
    const cmd = runCommand(q.value.trim());
    if (cmd && cmd.done) { if (!cmd.keep) { q.value = ''; autosize(q); } return; }
    if (cmd && cmd.text) { q.value = cmd.text; readOpts(); }
    if (settings.get('translate') && !q.dataset.keep && q.value.trim()) await translateBox();
  }
  const text = (over.text || q.value).trim();
  const urls = over.text ? [] : listOf(opts.urls);
  if (!text && !urls.length) return;

  // "only 2025", "newest first", "without pinterest": filter the last results, no new search
  if (!over.text && chat && !urls.length) {
    const last = [...chat.turns].reverse().find((x) => x.result && !x.result.error && x.result.mode !== 'note');
    const r = last ? detectRefine(text) : null;
    if (r && refineTurn(text, r, last)) return;
  }

  const base = {
    mode: over.mode || opts.mode, count: opts.count, maxPages: opts.maxPages, sources: opts.sources, length: opts.length, since: opts.since, lang: opts.lang,
    linkType: opts.linkType === 'auto' ? undefined : opts.linkType, sameSite: opts.sameSite,
    sites: listOf(opts.sites), blockSites: listOf(opts.blockSites), mustWords: listOf(opts.mustWords), excludeWords: listOf(opts.excludeWords), urls,
    names: opts.names || [], exact: !!opts.exact,
    rules: store.get('siteRules', {})
  };
  const { body, applied } = buildRequest(text, base);
  const extra = [];
  (opts.names || []).forEach((n) => { extra.push('Name: ' + n); recentNames.add(n); });
  if (opts.exact) extra.push('Exact name');
  if (opts.since && opts.since !== 'any') extra.push({ day: 'Today', week: 'This week', month: 'This month', year: 'This year' }[opts.since]);
  applied.unshift(...extra);
  if (over.tag) applied.unshift(over.tag);

  if (!chat) {
    chat = { id: uid(), title: (text || urls[0] || 'New search').slice(0, 70), created: Date.now(), updated: Date.now(), pinned: false, turns: [] };
    history.replaceState(null, '', '#/c/' + chat.id);
    $('.chat').classList.replace('empty', 'has-turns');
  }
  const turn = { id: uid(), text: text || urls.join(', '), mode: body.mode, applied, at: Date.now(), result: null };
  if (over.baseText) turn.baseText = over.baseText;
  chat.turns.push(turn);
  chat.opts = { ...opts, urls: '' };
  if (!over.text) { q.value = ''; delete q.dataset.keep; autosize(q); }
  $('#trNote').classList.add('hidden');
  $('#urls').value = ''; $('#urlBox').classList.add('hidden'); $('#urlBtn').classList.remove('on');
  const el = drawTurn(turn, true);
  scrollDown(true);

  running = new AbortController();
  updateSend();
  const stageEl = $('.stage-text', el);
  let s = 0;
  const timer = setInterval(() => {
    s = Math.min(s + 1, STAGES.length - 1);
    if (stageEl) { stageEl.classList.remove('swap'); void stageEl.offsetWidth; stageEl.classList.add('swap'); stageEl.textContent = STAGES[s] + '…'; }
    $$('.steps li', el).forEach((li) => { const n = Number(li.dataset.step); li.classList.toggle('done', n < s); li.classList.toggle('now', n === s); });
  }, 6000);
  try {
    const d = await api('/api/search', body, running.signal);
    turn.result = slimResult(d);
  } catch (err) {
    turn.result = { error: err.name === 'AbortError' ? 'Stopped.' : err.message };
  } finally {
    clearInterval(timer);
    running = null;
    updateSend();
  }
  chat.updated = Date.now();
  chats.put(chat);
  fillTurn(el, turn);
  if (hooksRef.onChange) hooksRef.onChange(chat.id);
}

const MODE_NAME = { videos: 'videos', images: 'pictures', news: 'news', links: 'links' };
/** Filters the last results in place of a new search. Returns true when handled. */
function refineTurn(text, r, last) {
  const q = $('#q');
  const baseText = last.baseText || last.text;
  const out = applyRefine(last.result, r);
  if (!out) return false;
  q.value = ''; delete q.dataset.keep; autosize(q);
  if (out.needSearch) {
    send({ text: baseText, mode: out.needSearch, baseText, tag: 'Same search, as ' + (MODE_NAME[out.needSearch] || out.needSearch) });
    return true;
  }
  const turn = { id: uid(), text, mode: last.result.mode, applied: ['From your last results'], at: Date.now(), baseText, refineOf: last.id };
  if (!out.kept) {
    const extra = r.op === 'year' ? r.year : r.op === 'word' ? r.word : r.op === 'site' ? 'site:' + r.site : '';
    turn.result = { mode: 'note', note: `None of your last ${out.total} results fit “${r.label}”.`, research: extra ? baseText + ' ' + extra : '' };
  } else turn.result = slimResult(out.result);
  chat.turns.push(turn);
  chat.updated = Date.now();
  chats.put(chat);
  drawTurn(turn, false);
  scrollDown(true);
  if (hooksRef.onChange) hooksRef.onChange(chat.id);
  return true;
}

function drawTurn(t, loading) {
  const wrap = document.createElement('section');
  wrap.className = 'turn';
  wrap.dataset.id = t.id;
  const tags = [t.mode && t.mode !== 'auto' ? MODES[t.mode] && MODES[t.mode].label : '', ...(t.applied || [])].filter(Boolean);
  wrap.innerHTML = `<div class="you"><div class="bubble">${esc(t.text)}</div>${tags.length ? `<div class="tags">${tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}</div>
    <div class="bot"><div class="avatar">${icon('logo')}</div><div class="bot-body"></div></div>`;
  $('#thread').appendChild(wrap);
  if (loading) {
    $('.bot-body', wrap).innerHTML = `<div class="working"><span class="dots"><i></i><i></i><i></i></span><span class="stage-text">${STAGES[0]}…</span></div>
      <ol class="steps">${STAGES.map((x, i) => `<li class="${i === 0 ? 'now' : ''}" data-step="${i}"><span class="step-dot">${icon('check')}</span><span>${x}</span></li>`).join('')}</ol>
      <div class="skel"><i></i><i></i><i class="short"></i></div>`;
    wrap.classList.add('loading');
  } else fillTurn(wrap, t);
  return wrap;
}

function fillTurn(wrap, t) {
  const body = $('.bot-body', wrap);
  wrap.classList.remove('loading');
  body.classList.add('fade-in');
  renderResult(body, t.result, {
    onMakeRule: (url) => hooksRef.onMakeRule && hooksRef.onMakeRule(url),
    onPreview: (url, tab) => hooksRef.onPreview && hooksRef.onPreview(url, tab),
    onResearch: (text) => { if (!running) send({ text, baseText: text }); },
    question: t.baseText && t.refineOf ? t.baseText + ' · ' + t.text : t.text
  });
  const tag = resultSummary(t.result);
  if (tag && t.result && !t.result.error) body.insertAdjacentHTML('afterbegin', `<div class="bot-title">${esc(tag)}</div>`);
}

function scrollDown(smooth) {
  const th = $('#thread');
  if (!th) return;
  const last = th.lastElementChild;
  if (last) last.scrollIntoView({ behavior: smooth && settings.get('animations') ? 'smooth' : 'auto', block: 'start' });
}

export function stopChat() { if (running) running.abort(); clearInterval(rotTimer); }
