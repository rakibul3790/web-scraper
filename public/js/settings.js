// Settings, with Memory and Site rules inside.
import { $, $$, esc, hostOf, cleanSite, store, settings, DEFAULTS, applyLook, MEMORY_KINDS, memory, teach, chats, api, toast, confirmBox, saveFile, timeAgo } from './core.js';
import { icon } from './icons.js';
import { voiceSupported } from './voice.js';

export const SECTIONS = [
  ['profile', 'Profile', 'user'],
  ['general', 'General', 'settings'],
  ['search', 'Search', 'search'],
  ['voice', 'Voice & translate', 'mic'],
  ['sources', 'Sources', 'layers'],
  ['memory', 'Memory', 'brain'],
  ['rules', 'Site rules', 'wand'],
  ['data', 'Data & privacy', 'database'],
  ['access', 'Access key', 'key'],
  ['about', 'About', 'info']
];

const ACCENTS = [['blue', 'Blue'], ['violet', 'Violet'], ['green', 'Green'], ['orange', 'Orange'], ['rose', 'Rose'], ['ink', 'Black and white']];

export function avatarBig() {
  const a = settings.get('avatar');
  const n = (settings.get('name') || '').trim();
  if (a) return `<img src="${esc(a)}" alt="">`;
  return n ? `<span>${esc([...n][0].toUpperCase())}</span>` : icon('user');
}
function exportAll() {
  const out = { app: 'web-scraper', version: 2, exported: new Date().toISOString(), data: {} };
  store.keys().forEach((k) => { if (k !== 'accessKey') out.data[k] = store.get(k); });
  saveFile('web-scraper-backup.json', JSON.stringify(out, null, 2), 'application/json');
}
function resizeImage(file, size = 160) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const k = Math.max(size / img.width, size / img.height);
      const w = img.width * k, h = img.height * k;
      c.getContext('2d').drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('That file is not a picture.'));
    img.src = URL.createObjectURL(file);
  });
}
function wireProfile() {
  $('#pfFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { settings.set('avatar', await resizeImage(f)); toast('Picture saved'); mountSettings($('#main'), 'profile'); }
    catch (err) { toast(err.message, 'err'); }
  };
  const rm = $('#pfRemove');
  if (rm) rm.onclick = () => { settings.set('avatar', ''); mountSettings($('#main'), 'profile'); };
  $('#pfExport').onclick = exportAll;
  const ins = $('#pfInstall');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) { ins.disabled = true; ins.innerHTML = `${icon('check')}<span>Installed</span>`; }
  ins.onclick = async () => {
    const p = window.__installPrompt;
    if (p) { p.prompt(); const r = await p.userChoice; if (r.outcome === 'accepted') { toast('Installed'); window.__installPrompt = null; } return; }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    toast(ios ? 'On iPhone: tap Share, then “Add to Home Screen”.' : 'In Chrome: open the ⋮ menu and tap “Install app” or “Add to Home screen”.');
  };
  $$('[data-seg="prefLang"] button').forEach((b) => b.addEventListener('click', () => {
    const bn = b.dataset.v === 'bn';
    settings.set('voiceLang', bn ? 'bn-BD' : 'en-US');
    settings.set('lang', bn ? 'bn' : 'en');
    settings.set('trDir', bn ? 'bn-en' : 'en-bn');
    toast(bn ? 'Voice and videos set to Bangla' : 'Voice and videos set to English');
  }));
  const nm = $('#myName');
  nm.addEventListener('input', () => { $('#pfName').textContent = nm.value.trim() || 'Add your name'; if (!settings.get('avatar')) $('#pfPic').innerHTML = nm.value.trim() ? `<span>${esc([...nm.value.trim()][0].toUpperCase())}</span>` : icon('user'); });
}

// ---------- small builders ----------
function row(label, desc, control, id = '') {
  return `<div class="set-row" ${id ? `id="${id}"` : ''}><div class="set-text"><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div><div class="set-control">${control}</div></div>`;
}
function toggle(key, label, desc) {
  return row(label, desc, `<label class="switch"><input type="checkbox" data-key="${key}" ${settings.get(key) ? 'checked' : ''}><span></span></label>`);
}
function select(key, label, options, desc) {
  const v = String(settings.get(key));
  return row(label, desc, `<select class="input" data-key="${key}" data-type="${typeof DEFAULTS[key]}">${options.map(([k, t]) => `<option value="${k}" ${String(k) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`);
}
function segmented(key, label, options, desc) {
  const v = String(settings.get(key));
  return row(label, desc, `<div class="seg" data-seg="${key}">${options.map(([k, t, ic]) => `<button type="button" data-v="${k}" class="${String(k) === v ? 'on' : ''}">${ic ? icon(ic) : ''}<span>${t}</span></button>`).join('')}</div>`);
}

// ---------- sections ----------
const VIEW = {
  profile: () => `<div class="profile-card card">
      <div class="pf-pic" id="pfPic">${avatarBig()}</div>
      <div class="pf-info"><b id="pfName">${esc(settings.get('name') || 'Add your name')}</b><small class="muted">Everything here stays in this browser. Nothing goes to a database.</small>
        <div class="btn-row"><label class="btn sm">${icon('upload')}<span>Choose picture</span><input type="file" id="pfFile" accept="image/*" hidden></label>${settings.get('avatar') ? `<button class="btn ghost sm" id="pfRemove">${icon('trash')}<span>Remove</span></button>` : ''}</div></div>
    </div>
    <div class="set-group">
      ${row('Your name', 'Used to greet you on the home page and on your profile.', `<input class="input" id="myName" maxlength="40" placeholder="Your name" value="${esc(settings.get('name') || '')}" autocomplete="given-name">`)}
      ${segmented('prefLang', 'Preferred language', [['bn', 'বাংলা'], ['en', 'English']], 'Sets the voice language, the video language and the translate direction for you. The app’s own words stay in English.')}
    </div>
    <div class="set-group">
      ${row('Install on this device', 'Open it like an app from your home screen, full screen.', `<button class="btn" id="pfInstall">${icon('download')}<span>Install app</span></button>`)}
      ${row('Export all my data', 'Profile, settings, memory, taught rules, saved results, watches and chats in one file.', `<button class="btn ghost" id="pfExport">${icon('download')}<span>Export</span></button>`)}
    </div>`,
  general: () => `<div class="set-group">
      ${row('Colour', 'The colour for buttons, highlights and the logo.', `<div class="swatches" data-seg="accent" role="radiogroup" aria-label="Colour">${ACCENTS.map(([k, t]) => `<button type="button" data-v="${k}" class="sw sw-${k} ${settings.get('accent') === k ? 'on' : ''}" title="${t}" aria-label="${t}">${icon('check')}</button>`).join('')}</div>`)}
    </div>
    <div class="set-group">
      ${segmented('theme', 'Theme', [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'monitor']])}
      ${segmented('fontSize', 'Text size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']])}
      ${segmented('density', 'Spacing', [['compact', 'Compact'], ['comfortable', 'Comfortable']])}
      ${toggle('animations', 'Animations', 'Smooth motion when things open, close and load.')}
    </div>
    <div class="set-group">
      ${toggle('sendOnEnter', 'Enter sends', 'Shift + Enter makes a new line. When off, only the send button searches.')}
      ${toggle('showSources', 'Show the sources list', 'Cards for each page read, under answers.')}
      ${toggle('previewLinks', 'Preview links inside the app', 'Tapping a link in an answer shows the page here first. Ctrl or ⌘ + click still opens the site.')}
    </div>`,
  search: () => `<div class="set-group">
      ${select('mode', 'Start in this mode', [['auto', 'Auto'], ['answers', 'Answers'], ['videos', 'Videos'], ['links', 'Links']], 'Auto picks from your words: “video” gives videos, “pdf links” gives links.')}
      ${select('count', 'How many results', [['auto', 'Auto (about 10)'], ['5', '5'], ['8', '8'], ['10', '10'], ['15', '15'], ['20', '20'], ['30', '30']])}
      ${select('maxPages', 'Pages to read', [[3, '3, fastest'], [4, '4'], [6, '6'], [8, '8'], [10, '10'], [12, '12, slowest']], 'More pages give fuller answers but take longer.')}
    </div>
    <div class="set-group">
      ${select('length', 'Video length', [['any', 'Any'], ['short', 'Under 4 min'], ['medium', '4 to 20 min'], ['long', 'Over 20 min']])}
      ${select('since', 'Uploaded', [['any', 'Any time'], ['day', 'Today'], ['week', 'This week'], ['month', 'This month'], ['year', 'This year']])}
      ${select('lang', 'Video language', [['any', 'Any'], ['en', 'English'], ['bn', 'Bangla']])}
      ${select('linkType', 'Link type', [['auto', 'From my words'], ['all', 'All'], ['pdf', 'PDF'], ['document', 'Documents'], ['image', 'Images'], ['video', 'Videos'], ['audio', 'Audio'], ['download', 'Downloads'], ['page', 'Web pages']])}
      ${toggle('sameSite', 'Links: stay inside the same site', '')}
    </div>
    <div class="set-group">
      ${toggle('useTeach', 'Use taught rules', 'Rules from the Teach page change what you search for.')}
      ${toggle('useMemory', 'Use memory', 'Favourite sites, hidden sites, shortcuts and your place change results.')}
    </div>`,
  voice: () => `<div class="set-group">
      ${voiceSupported ? '' : `<div class="notice">${icon('info')}<span>This browser has no voice input. Use Chrome or Edge.</span></div>`}
      ${select('voiceLang', 'I speak', [['bn-BD', 'বাংলা (Bangladesh)'], ['bn-IN', 'বাংলা (India)'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-IN', 'English (India)'], ['hi-IN', 'हिन्दी']])}
      ${toggle('voiceAutoSend', 'Search as soon as I stop talking', 'Off: your words go into the box and you press send. On: it searches by itself.')}
    </div>
    <div class="set-group">
      ${toggle('translate', 'Auto-translate before searching', 'You can always press “Use original” under the box.')}
      ${segmented('trDir', 'Direction', [['bn-en', 'বাংলা → English'], ['en-bn', 'English → বাংলা']])}
      ${toggle('browserTranslator', 'Use the browser’s own translator first', 'Chrome can translate on your device. Otherwise the free MyMemory service is used (about 5,000 characters a day).')}
    </div>`,
  sources: () => `<div class="set-group">
      <div class="set-row"><div class="set-text"><b>Video sources</b><small>Where to look for videos. Saying “YouTube” in a search always means YouTube only.</small></div></div>
      ${[['youtube', 'YouTube', 'play', 'Needs a YouTube API key on the server when the site runs on Vercel.'], ['dailymotion', 'Dailymotion', 'video', 'Works without a key.'], ['commons', 'Wikimedia Commons', 'image', 'Free videos from Wikipedia’s media library.'], ['web', 'Other websites', 'globe', 'Videos found on normal web pages.']].map(([k, t, ic, d]) => row(`<span class="lbl-ic">${icon(ic)}${t}</span>`, d, `<label class="switch"><input type="checkbox" data-source="${k}" ${settings.get('sources').includes(k) ? 'checked' : ''}><span></span></label>`)).join('')}
    </div>
    <div class="set-group"><div class="set-row"><div class="set-text"><b>Server status</b><small id="srvStatus">Checking…</small></div></div></div>`,
  memory: () => `<p class="lead">Things it remembers about how you search. Everything stays in this browser.</p>
    <form class="card mem-add" id="memAdd">
      <div class="row2">
        <label class="field"><span>Kind</span><select class="input" id="memKind">${Object.entries(MEMORY_KINDS).map(([k, m]) => `<option value="${k}">${m.label}</option>`).join('')}</select></label>
        <label class="field grow"><span>What to remember</span><input class="input" id="memValue" placeholder="${esc(MEMORY_KINDS.favSite.placeholder)}"></label>
      </div>
      <div class="mem-foot"><small class="muted" id="memHint">${esc(MEMORY_KINDS.favSite.hint)}</small><button class="btn primary" type="submit">${icon('plus')}<span>Add</span></button></div>
    </form>
    <div class="mem-tools"><div class="search-in">${icon('search')}<input class="input" id="memFilter" placeholder="Search memory"></div></div>
    <div id="memList"></div>`,
  rules: () => `<p class="lead">A site rule picks exact parts from one website, like the product name and price. When a result comes from that site, those parts show in a table.</p>
    <div class="card">
      <div class="card-head"><h2>Open a page from the site</h2></div>
      <div class="inline-form"><input class="input" id="inspectUrl" placeholder="https://example.com/product/123"><button class="btn primary" id="inspectBtn">${icon('search')}<span>Look at it</span></button></div>
      <div class="pick-cta"><button class="btn ghost sm" id="pickBtn">${icon('pointer')}<span>Pick parts on the page</span></button><small class="muted">See the page as plain parts and tap the ones you want, like the name or the price.</small></div>
      <div id="inspectStatus" class="hidden"></div>
      <div id="pickView" class="hidden"></div>
      <div id="suggestions" class="hidden">
        <p class="muted small">Tap a part to add it.</p><div class="chips" id="suggestFields"></div>
        <div id="suggestListsWrap" class="hidden"><p class="muted small">Repeating lists (for many items on one page):</p><div class="chips" id="suggestLists"></div></div>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h2>Rule</h2></div>
      <div class="row2"><label class="field"><span>Website</span><input class="input" id="ruleDomain" placeholder="example.com"></label>
      <label class="field"><span>Repeating list (optional)</span><input class="input" id="ruleList" placeholder=".product-card"></label></div>
      <div class="table-wrap"><table class="data rule-table"><thead><tr><th>Name</th><th>CSS selector</th><th>Take</th><th title="Every match">All</th><th></th></tr></thead><tbody id="ruleFields"></tbody></table></div>
      <div class="btn-row spread"><button class="btn ghost" id="addField">${icon('plus')}<span>Add a part</span></button><div class="btn-row"><button class="btn ghost" id="testRule">${icon('play')}<span>Test</span></button><button class="btn primary" id="saveRule">${icon('check')}<span>Save rule</span></button></div></div>
      <div id="testOut"></div>
    </div>
    <div class="card">
      <div class="card-head"><h2>Saved site rules</h2><div class="btn-row"><button class="btn ghost sm" id="exportRules">${icon('download')}<span>Export</span></button><label class="btn ghost sm">${icon('upload')}<span>Import</span><input id="importRules" type="file" accept="application/json" hidden></label></div></div>
      <div id="savedRules"></div>
    </div>`,
  data: () => `<div class="set-group">
      ${toggle('saveChats', 'Keep chat history', 'Off: new chats are not saved.')}
      ${select('keepDays', 'Delete chats older than', [[0, 'Never'], [1, '1 day'], [7, '7 days'], [30, '30 days'], [90, '90 days']], 'Pinned chats are always kept.')}
      ${row('Chats saved', '', `<span class="muted" id="chatCount"></span>`)}
    </div>
    <div class="set-group">
      ${row('Export everything', 'Settings, memory, taught rules, site rules, saved results, watches and chats in one file.', `<button class="btn ghost" id="exportAll">${icon('download')}<span>Export</span></button>`)}
      ${row('Import', 'Load a file you exported before. It replaces what is here.', `<label class="btn ghost">${icon('upload')}<span>Import</span><input type="file" id="importAll" accept="application/json" hidden></label>`)}
    </div>
    <div class="set-group danger-zone">
      ${row('Clear all chats', '', `<button class="btn ghost danger-text" id="clearChats">${icon('trash')}<span>Clear</span></button>`)}
      ${row('Clear memory', '', `<button class="btn ghost danger-text" id="clearMemory">${icon('trash')}<span>Clear</span></button>`)}
      ${row('Reset everything', 'Back to how it was on first visit.', `<button class="btn danger" id="resetAll">${icon('refresh')}<span>Reset</span></button>`)}
    </div>
    <p class="muted small">Nothing is sent to a database. Your searches go to the scraper on the server, which reads public pages and sends the results back.</p>`,
  access: () => `<div class="set-group">
      ${row('Access key', 'Only needed if the owner of this site set one. Kept in this browser.', `<div class="inline-form"><input class="input" id="accessKey" type="password" placeholder="Not set" value="${esc(store.get('accessKey', ''))}" autocomplete="off"><button class="btn ghost" id="saveKey">Save</button></div>`)}
      ${row('Status', '', `<span class="muted" id="keyStatus">Checking…</span>`)}
    </div>`,
  about: () => `<div class="about">
      <div class="about-head"><span class="logo-mark">${icon('logo')}</span><div><b>Web Scraper</b><small class="muted">Plain code. No AI and no paid service.</small></div></div>
      <h3>How it works</h3>
      <ol class="how"><li>It looks your words up on public search engines and sites.</li><li>It opens the pages, skipping any that ask bots to stay away.</li><li>It picks the sentences, videos or links that match your words best.</li></ol>
      <h3>Keyboard</h3>
      <dl class="kv"><dt><kbd>Enter</kbd></dt><dd>Search</dd><dt><kbd>Shift</kbd> + <kbd>Enter</kbd></dt><dd>New line</dd><dt><kbd>Ctrl</kbd> + <kbd>K</kbd></dt><dd>New chat</dd><dt><kbd>Ctrl</kbd> + <kbd>B</kbd></dt><dd>Show or hide the side bar</dd><dt><kbd>/</kbd></dt><dd>Jump to the search box</dd></dl>
      <h3>Good to know</h3>
      <ul class="how"><li>On Vercel, many search engines block the server, so answers come mostly from Wikipedia. On your own computer (npm start) more sources work.</li><li>YouTube on Vercel needs a YouTube API key on the server.</li><li>Voice input works in Chrome and Edge.</li></ul>
    </div>`
};

export function mountSettings(main, section) {
  if (!VIEW[section]) section = 'profile';
  main.innerHTML = `<div class="page settings">
    <header class="page-head"><div><h1>Settings</h1><p>Saved in this browser right away.</p></div></header>
    <div class="set-layout">
      <nav class="set-nav" aria-label="Settings sections">${SECTIONS.map(([k, t, ic]) => `<a href="#/settings/${k}" class="${k === section ? 'on' : ''}">${icon(ic)}<span>${t}</span></a>`).join('')}</nav>
      <section class="set-body fade-in" id="setBody"><h2 class="set-title">${SECTIONS.find((s) => s[0] === section)[1]}</h2>${VIEW[section]()}</section>
    </div>
  </div>`;
  wireCommon($('#setBody'));
  const on = $('.set-nav a.on');
  if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  const nm = $('#myName');
  if (nm) { let t; nm.oninput = () => { clearTimeout(t); t = setTimeout(() => settings.set('name', nm.value.trim()), 300); }; nm.onchange = () => { settings.set('name', nm.value.trim()); toast('Saved'); }; }
  const after = { profile: wireProfile, sources: wireSources, memory: wireMemory, rules: wireRules, data: wireData, access: wireAccess }[section];
  if (after) after();
}

function wireCommon(root) {
  $$('[data-key]', root).forEach((el) => {
    el.onchange = () => {
      const k = el.dataset.key;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.type === 'number') v = Number(v);
      settings.set(k, v);
      if (k === 'keepDays') chats.prune();
      if (k === 'animations') applyLook();
      toast('Saved');
    };
  });
  $$('[data-seg]', root).forEach((seg) => {
    $$('button', seg).forEach((b) => (b.onclick = () => {
      settings.set(seg.dataset.seg, b.dataset.v);
      $$('button', seg).forEach((x) => x.classList.toggle('on', x === b));
      applyLook();
    }));
  });
}

async function wireSources() {
  $$('[data-source]').forEach((el) => (el.onchange = () => {
    const list = $$('[data-source]').filter((c) => c.checked).map((c) => c.dataset.source);
    if (!list.length) { el.checked = true; toast('Keep at least one source.', 'err'); return; }
    settings.set('sources', list);
    toast('Saved');
  }));
  try {
    const s = await api('/api/status');
    $('#srvStatus').innerHTML = `${s.youtubeApiKey ? 'YouTube API key is set, so YouTube works.' : 'No YouTube API key on the server. YouTube results may be empty on Vercel.'}${s.onVercel ? ' Running on Vercel' + (s.region ? ' (' + esc(s.region) + ')' : '') + '.' : ' Running on your own computer.'}`;
  } catch (err) { $('#srvStatus').textContent = 'Could not check: ' + err.message; }
}

async function wireAccess() {
  $('#saveKey').onclick = () => { store.set('accessKey', $('#accessKey').value.trim()); toast('Saved'); check(); };
  async function check() {
    try { const s = await api('/api/status'); $('#keyStatus').textContent = s.accessKeyRequired ? 'This site asks for a key.' : 'This site does not need a key.'; }
    catch (err) { $('#keyStatus').textContent = err.message; }
  }
  check();
}

// ---------- memory ----------
function wireMemory() {
  const kind = $('#memKind');
  kind.onchange = () => { $('#memValue').placeholder = MEMORY_KINDS[kind.value].placeholder; $('#memHint').textContent = MEMORY_KINDS[kind.value].hint; };
  $('#memAdd').onsubmit = (e) => {
    e.preventDefault();
    let v = $('#memValue').value.trim();
    if (!v) return;
    if (kind.value === 'favSite' || kind.value === 'blockSite') v = cleanSite(v);
    if (kind.value === 'shortcut' && !/=/.test(v)) { toast('Write it like: s24 = Samsung Galaxy S24 Ultra', 'err'); return; }
    if (!memory.add(kind.value, v)) { toast('Already remembered.', 'err'); return; }
    $('#memValue').value = '';
    drawMemory();
    toast('Remembered');
  };
  $('#memFilter').oninput = drawMemory;
  drawMemory();
}

function drawMemory() {
  const f = ($('#memFilter') && $('#memFilter').value.trim().toLowerCase()) || '';
  const all = memory.list();
  const list = all.filter((m) => !f || m.value.toLowerCase().includes(f) || MEMORY_KINDS[m.kind].label.toLowerCase().includes(f));
  const box = $('#memList');
  if (!all.length) {
    box.innerHTML = `<div class="empty-state">${icon('brain', 'big')}<h3>Nothing remembered yet</h3><p>Add a favourite site, a site to hide, words to leave out, your place or a shortcut.</p></div>`;
    return;
  }
  if (!list.length) { box.innerHTML = '<p class="muted">Nothing matches.</p>'; return; }
  box.innerHTML = Object.entries(MEMORY_KINDS).map(([k, meta]) => {
    const items = list.filter((m) => m.kind === k);
    if (!items.length) return '';
    return `<div class="mem-group"><div class="mem-group-head">${icon(meta.icon)}<b>${meta.label}</b><span class="muted">${items.length}</span></div>
      ${items.map((m, i) => `<div class="mem ${m.on ? '' : 'off'}" data-id="${m.id}" style="--i:${i}">
        <div class="mem-text"><span class="mem-value">${esc(m.value)}</span><small class="muted">Added ${timeAgo(m.created)}${m.used ? ' · used ' + m.used + (m.used === 1 ? ' time' : ' times') : ''}</small></div>
        <div class="mem-actions">
          <label class="switch" title="Use it"><input type="checkbox" data-on ${m.on ? 'checked' : ''}><span></span></label>
          <button class="icon-btn sm" data-edit aria-label="Edit">${icon('pencil')}</button>
          <button class="icon-btn sm" data-del aria-label="Delete">${icon('trash')}</button>
        </div></div>`).join('')}</div>`;
  }).join('');
  $$('.mem', box).forEach((el) => {
    const id = el.dataset.id;
    const m = all.find((x) => x.id === id);
    $('[data-on]', el).onchange = (e) => { memory.update(id, { on: e.target.checked }); el.classList.toggle('off', !e.target.checked); };
    $('[data-del]', el).onclick = async () => { if (await confirmBox('Forget “' + m.value + '”?', 'Forget')) { memory.remove(id); drawMemory(); toast('Forgotten'); } };
    $('[data-edit]', el).onclick = () => {
      const t = $('.mem-text', el);
      t.innerHTML = `<form class="inline-form"><input class="input" value="${esc(m.value)}"><button class="btn primary sm">Save</button><button type="button" class="btn ghost sm" data-cancel>Cancel</button></form>`;
      const form = $('form', t);
      const input = $('input', form);
      input.focus(); input.select();
      $('[data-cancel]', form).onclick = drawMemory;
      form.onsubmit = (e) => {
        e.preventDefault();
        let v = input.value.trim();
        if (!v) return;
        if (m.kind === 'favSite' || m.kind === 'blockSite') v = cleanSite(v);
        memory.update(id, { value: v });
        drawMemory();
        toast('Updated');
      };
    };
  });
}

// ---------- site rules (ported) ----------
function fieldRow(f = { name: '', selector: '', attr: '', all: false }) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td><input class="input f-name" placeholder="price" value="${esc(f.name)}"></td>
    <td><input class="input f-sel" placeholder=".price" value="${esc(f.selector)}"></td>
    <td><select class="input f-attr"><option value="">Text</option><option value="href">Link</option><option value="src">Image</option><option value="content">content</option><option value="datetime">datetime</option><option value="title">title</option></select></td>
    <td class="c"><input type="checkbox" class="f-all" ${f.all ? 'checked' : ''} title="Take every match"></td>
    <td class="c"><button class="icon-btn sm" title="Remove" aria-label="Remove">${icon('x')}</button></td>`;
  const sel = tr.querySelector('.f-attr');
  if (f.attr && ![...sel.options].some((o) => o.value === f.attr)) sel.add(new Option(f.attr, f.attr));
  sel.value = f.attr || '';
  tr.querySelector('button').onclick = () => tr.remove();
  $('#ruleFields').appendChild(tr);
  return tr;
}
function readEditor() {
  return {
    domain: cleanSite($('#ruleDomain').value),
    rule: {
      listSelector: $('#ruleList').value.trim() || undefined,
      fields: $$('#ruleFields tr').map((tr) => ({
        name: tr.querySelector('.f-name').value.trim(), selector: tr.querySelector('.f-sel').value.trim(),
        attr: tr.querySelector('.f-attr').value || undefined, all: tr.querySelector('.f-all').checked || undefined
      })).filter((f) => f.name && f.selector)
    }
  };
}
function loadEditor(domain, rule) {
  $('#ruleDomain').value = domain || '';
  $('#ruleList').value = (rule && rule.listSelector) || '';
  $('#ruleFields').innerHTML = '';
  ((rule && rule.fields) || []).forEach(fieldRow);
  if (!$('#ruleFields').children.length) fieldRow();
}
function guessName(s) {
  const map = { heading: 'title', price: 'price', amount: 'price', cost: 'price', title: 'title', name: 'name', headline: 'title', date: 'date', time: 'date', author: 'author', byline: 'author', rating: 'rating', stars: 'rating', review: 'reviews', brand: 'brand', model: 'model', location: 'location', address: 'address', salary: 'salary', company: 'company', stock: 'stock', availability: 'stock' };
  return map[s.why] || s.why || 'field';
}
function status(el, html, kind) { el.className = 'notice ' + (kind || ''); el.innerHTML = html; }

async function inspect(withTest) {
  const url = $('#inspectUrl').value.trim();
  const st = $('#inspectStatus');
  if (!url) { toast('Paste a page from the site first.', 'err'); $('#inspectUrl').focus(); return; }
  status(st, '<span class="spinner"></span><span>Opening the page…</span>');
  try {
    const body = { url };
    if (withTest) body.rule = readEditor().rule;
    const d = await api('/api/inspect', body);
    if (d.error) { status(st, icon('alert') + '<span>' + esc(d.error) + '</span>', 'err'); return; }
    st.className = 'hidden';
    if (!$('#ruleDomain').value) $('#ruleDomain').value = hostOf(d.url);
    if (withTest) return renderTest(d.test);
    $('#suggestions').classList.remove('hidden');
    $('#suggestFields').innerHTML = d.fields.length
      ? d.fields.map((s, i) => `<button class="chip" data-i="${i}"><code>${esc(s.selector)}</code><span>${esc(s.sample)}</span>${s.count > 1 ? `<small>×${s.count}</small>` : ''}</button>`).join('')
      : '<span class="muted small">No obvious parts found. You can still type a CSS selector.</span>';
    $$('#suggestFields .chip').forEach((b) => (b.onclick = () => {
      const s = d.fields[b.dataset.i];
      const empty = $$('#ruleFields tr').find((tr) => !tr.querySelector('.f-sel').value);
      const tr = empty || fieldRow();
      tr.querySelector('.f-name').value = tr.querySelector('.f-name').value || guessName(s);
      tr.querySelector('.f-sel').value = s.selector;
      b.classList.add('on');
    }));
    $('#suggestListsWrap').classList.toggle('hidden', !d.lists.length);
    $('#suggestLists').innerHTML = d.lists.map((s, i) => `<button class="chip" data-i="${i}"><code>${esc(s.selector)} ×${s.count}</code><span>${esc(s.sample)}</span></button>`).join('');
    $$('#suggestLists .chip').forEach((b) => (b.onclick = () => { $('#ruleList').value = d.lists[b.dataset.i].selector; b.classList.add('on'); }));
  } catch (err) { status(st, icon('alert') + '<span>' + esc(err.message) + '</span>', 'err'); }
}
// ---------- point and pick ----------
const PICK_NAME = { h1: 'title', h2: 'heading', h3: 'heading', img: 'image', time: 'date', a: 'link', cite: 'author', small: 'note' };
function pickName(b) {
  if (b.price) return 'price';
  if (/\b(\d(\.\d)?\s*(out of|\/)\s*5|stars?)\b/i.test(b.text)) return 'rating';
  if (/^(by\s|লেখক)/i.test(b.text)) return 'author';
  return PICK_NAME[b.tag] || 'text';
}
async function pickOnPage() {
  const url = $('#inspectUrl').value.trim();
  const st = $('#inspectStatus');
  if (!/^https?:\/\//i.test(url)) { toast('Paste a full page link from the site first.', 'err'); $('#inspectUrl').focus(); return; }
  status(st, '<span class="spinner"></span><span>Opening the page…</span>');
  try {
    const d = await api('/api/inspect', { url, blocks: true });
    if (d.error) { status(st, icon('alert') + '<span>' + esc(d.error) + '</span>', 'err'); return; }
    st.className = 'hidden';
    if (!$('#ruleDomain').value) $('#ruleDomain').value = hostOf(d.url);
    drawPick(d.blocks || [], d.url);
  } catch (err) { status(st, icon('alert') + '<span>' + esc(err.message) + '</span>', 'err'); }
}
function drawPick(blocks, url) {
  const v = $('#pickView');
  v.classList.remove('hidden');
  if (!blocks.length) { v.innerHTML = `<div class="notice">${icon('info')}<span>This page shows no readable parts here. It may build itself with scripts. Try “Look at it” or type a CSS selector.</span></div>`; return; }
  v.innerHTML = `<div class="pick-head"><b>${icon('pointer')}Tap a part of the page</b><span class="muted small">${esc(hostOf(url))} · ${blocks.length} parts</span><button class="icon-btn sm" id="pickClose" aria-label="Close">${icon('x')}</button></div>
    <div class="pick-page" id="pickPage">${blocks.map((b) => {
      const cls = ['pb', 'pb-' + b.tag, b.price ? 'pb-price' : '', b.list ? 'pb-list' : ''].join(' ');
      const inner = b.img ? `<img src="${esc(safeHrefLocal(b.img))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('Picture'))"><span>${esc(b.text)}</span>` : esc(b.text);
      return `<button type="button" class="${cls}" data-pi="${b.i}">${inner}${b.count > 1 ? `<small>×${b.list ? b.listCount : b.count}</small>` : ''}</button>`;
    }).join('')}</div>
    <div class="pick-bar hidden" id="pickBar"></div>`;
  $('#pickClose').onclick = () => v.classList.add('hidden');
  const byI = new Map(blocks.map((b) => [String(b.i), b]));
  $('#pickPage').onclick = (e) => {
    const el = e.target.closest('[data-pi]');
    if (!el) return;
    const b = byI.get(el.dataset.pi);
    const same = (x) => (b.list ? x.list === b.list && x.rel === b.rel : x.sel === b.sel);
    $$('#pickPage .pb').forEach((x) => { const o = byI.get(x.dataset.pi); x.classList.toggle('picked', x === el); x.classList.toggle('also', x !== el && same(o)); });
    const n = b.list ? b.listCount : b.count;
    const bar = $('#pickBar');
    bar.classList.remove('hidden');
    bar.innerHTML = `<div class="pk-what"><b>${esc(b.text.slice(0, 80))}</b><small>${n > 1 ? (b.list ? `The same part in ${n} items on this page` : `${n} parts like it on this page`) : 'Only this part'}</small></div>
      <div class="pk-form"><input class="input" id="pkName" value="${esc(pickName(b))}" aria-label="Name for this part">
        <select class="input" id="pkTake" aria-label="What to take"><option value="">Text</option>${b.href ? '<option value="href">Link</option>' : ''}${b.img ? `<option value="${esc(b.attr || 'src')}" selected>Picture link</option>` : ''}</select>
        ${n > 1 && !b.list ? '<label class="check"><input type="checkbox" id="pkAll"><span>All of them</span></label>' : ''}
        <button class="btn primary sm" id="pkAdd">${icon('plus')}<span>Add</span></button></div>`;
    bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('#pkAdd').onclick = () => {
      const name = $('#pkName').value.trim() || pickName(b);
      if (b.list) {
        const cur = $('#ruleList').value.trim();
        if (cur && cur !== b.list) { toast('This part sits in another list than your rule. Clear “Repeating list” first.', 'err'); return; }
        $('#ruleList').value = b.list;
      }
      const empty = $$('#ruleFields tr').find((tr) => !tr.querySelector('.f-sel').value);
      const tr = empty || fieldRow();
      tr.querySelector('.f-name').value = name;
      tr.querySelector('.f-sel').value = b.list ? b.rel : b.sel;
      const take = $('#pkTake').value;
      const sel = tr.querySelector('.f-attr');
      if (take && ![...sel.options].some((o) => o.value === take)) sel.add(new Option(take, take));
      sel.value = take;
      tr.querySelector('.f-all').checked = !!($('#pkAll') && $('#pkAll').checked);
      el.classList.add('added');
      toast('Added “' + name + '”. Press Test to check it.');
      bar.classList.add('hidden');
    };
  };
}
const safeHrefLocal = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

function renderTest(t) {
  if (!t) return;
  let html = '';
  if (t.errors && t.errors.length) html += `<div class="notice err">${icon('alert')}<span>${esc(t.errors.join('; '))}</span></div>`;
  if (t.items && t.items.length) {
    const cols = [...new Set(t.items.flatMap((x) => Object.keys(x)))];
    html += `<p class="muted small">${t.items.length} item(s) found. First 10:</p><div class="table-wrap"><table class="data"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.items.slice(0, 10).map((it) => `<tr>${cols.map((c) => `<td>${esc(Array.isArray(it[c]) ? it[c].join(', ') : it[c] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  } else if (Object.keys(t.fields || {}).length) {
    html += `<div class="table-wrap"><table class="data"><tbody>${Object.entries(t.fields).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(Array.isArray(v) ? v.join(', ') : v) || '<span class="muted">nothing found</span>'}</td></tr>`).join('')}</tbody></table></div>`;
  } else html += '<p class="muted">Nothing found. Check the selectors.</p>';
  $('#testOut').innerHTML = html;
}
function renderSaved() {
  const rules = store.get('siteRules', {});
  const keys = Object.keys(rules);
  $('#savedRules').innerHTML = keys.length
    ? keys.map((k) => `<div class="saved-rule"><span class="fav"><img src="https://icons.duckduckgo.com/ip3/${encodeURIComponent(k)}.ico" alt="" loading="lazy" onerror="this.remove()"></span><div class="grow"><b>${esc(k)}</b><small class="muted">${rules[k].listSelector ? 'List of items · ' : ''}${esc((rules[k].fields || []).map((f) => f.name).join(', '))}</small></div>
        <button class="icon-btn sm" data-edit="${esc(k)}" aria-label="Edit">${icon('pencil')}</button><button class="icon-btn sm" data-del="${esc(k)}" aria-label="Delete">${icon('trash')}</button></div>`).join('')
    : '<p class="muted">No site rules yet.</p>';
  $$('#savedRules [data-edit]').forEach((b) => (b.onclick = () => { loadEditor(b.dataset.edit, rules[b.dataset.edit]); $('#ruleDomain').scrollIntoView({ behavior: 'smooth', block: 'center' }); }));
  $$('#savedRules [data-del]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Delete the rule for ' + b.dataset.del + '?'))) return;
    delete rules[b.dataset.del];
    store.set('siteRules', rules);
    renderSaved();
  }));
}
export function prefillSiteRule(url) { sessionStorage.setItem('ws2.inspect', url); }
function wireRules() {
  loadEditor('', null);
  $('#addField').onclick = () => fieldRow();
  $('#inspectBtn').onclick = () => inspect(false);
  $('#pickBtn').onclick = pickOnPage;
  $('#inspectUrl').onkeydown = (e) => { if (e.key === 'Enter') inspect(false); };
  $('#testRule').onclick = () => inspect(true);
  $('#saveRule').onclick = () => {
    const { domain, rule } = readEditor();
    if (!domain) { toast('Type the website, e.g. example.com', 'err'); return; }
    if (!rule.fields.length) { toast('Add at least one part with a name and a selector.', 'err'); return; }
    const rules = store.get('siteRules', {});
    rules[domain] = rule;
    store.set('siteRules', rules);
    renderSaved();
    toast('Saved. Results from ' + domain + ' will show these parts.');
  };
  $('#exportRules').onclick = () => saveFile('web-scraper-site-rules.json', JSON.stringify(store.get('siteRules', {}), null, 2), 'application/json');
  $('#importRules').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad');
      store.set('siteRules', { ...store.get('siteRules', {}), ...data });
      renderSaved();
      toast('Imported');
    } catch (_) { toast('That file is not a site rules file.', 'err'); }
    e.target.value = '';
  };
  renderSaved();
  const pre = sessionStorage.getItem('ws2.inspect');
  if (pre) { sessionStorage.removeItem('ws2.inspect'); $('#inspectUrl').value = pre; inspect(false); }
}

// ---------- data ----------
function wireData() {
  const count = () => { $('#chatCount').textContent = chats.list().length + ' chats'; };
  count();
  $('#exportAll').onclick = exportAll;
  $('#importAll').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || j.app !== 'web-scraper' || typeof j.data !== 'object') throw new Error('bad');
      if (!(await confirmBox('Replace what is in this browser with the file?', 'Replace'))) return;
      Object.entries(j.data).forEach(([k, v]) => { if (k !== 'accessKey') store.set(k, v); });
      ['settings', 'memory', 'teach', 'chats', 'saved', 'watches'].forEach((ev) => window.dispatchEvent(new Event(ev)));
      applyLook();
      toast('Imported');
      count();
    } catch (_) { toast('That is not a backup file from this app.', 'err'); }
    e.target.value = '';
  };
  $('#clearChats').onclick = async () => { if (await confirmBox('Delete all chats? Pinned ones too.')) { chats.clear(); count(); toast('Chats cleared'); } };
  $('#clearMemory').onclick = async () => { if (await confirmBox('Forget everything in memory?', 'Forget all')) { memory.save([]); toast('Memory cleared'); } };
  $('#resetAll').onclick = async () => {
    if (!(await confirmBox('Reset everything? Chats, memory, taught rules, site rules and settings will be deleted.', 'Reset'))) return;
    store.keys().forEach((k) => store.remove(k));
    settings.reset();
    store.set('migrated', true);
    location.hash = '#/';
    location.reload();
  };
}
