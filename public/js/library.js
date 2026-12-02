// Saved results and watched pages.
import { $, $$, esc, api, hostOf, safeHref, saved, watches, timeAgo, toast, confirmBox, saveFile, csv } from './core.js';
import { icon } from './icons.js';

const KIND = { answer: ['Answer', 'fileText'], video: ['Video', 'video'], link: ['Link', 'link'], page: ['Page', 'globe'] };

// ---------- Saved ----------
export function mountSaved(main, hooks = {}) {
  let filter = 'all';
  let text = '';
  main.innerHTML = `<div class="page">
    <header class="page-head"><div><h1>Saved</h1><p>Answers, videos and links you kept. They stay in this browser.</p></div>
      <div class="btn-row"><button class="btn ghost sm" id="svExport">${icon('download')}<span>Export</span></button></div></header>
    <div class="lib-tools"><div class="search-in">${icon('search')}<input class="input" id="svFilter" placeholder="Search saved"></div>
      <div class="seg small" id="svKinds">${[['all', 'All'], ['answer', 'Answers'], ['video', 'Videos'], ['link', 'Links'], ['page', 'Pages']].map(([k, t]) => `<button data-k="${k}" class="${k === 'all' ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    <div id="svList"></div>
  </div>`;
  const draw = () => {
    const all = saved.list();
    const list = all.filter((x) => (filter === 'all' || x.kind === filter) && (!text || ((x.title || '') + ' ' + (x.text || '') + ' ' + (x.url || '') + ' ' + (x.query || '')).toLowerCase().includes(text)));
    const box = $('#svList');
    if (!all.length) {
      box.innerHTML = `<div class="empty-state">${icon('star', 'big')}<h3>Nothing saved yet</h3><p>Press the star on an answer, a video or a link to keep it here.</p><a class="btn primary" href="#/">${icon('search')}<span>Start a search</span></a></div>`;
      return;
    }
    if (!list.length) { box.innerHTML = '<p class="muted">Nothing matches.</p>'; return; }
    box.innerHTML = `<div class="saved-grid">${list.map((x, i) => {
      const [label, ic] = KIND[x.kind] || KIND.link;
      return `<article class="saved-card k-${x.kind}" style="--i:${Math.min(i, 20)}" data-id="${x.id}">
        ${x.kind === 'video' && x.thumb ? `<a class="v-thumb" href="${esc(safeHref(x.url))}" target="_blank" rel="noopener noreferrer"><span class="v-ph">${icon('video')}</span><img src="${esc(x.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"><span class="v-play">${icon('play')}</span></a>` : ''}
        <div class="saved-top"><span class="saved-kind">${icon(ic)}${label}</span><small class="muted">${timeAgo(x.at)}</small></div>
        ${x.kind === 'answer' ? `<a class="saved-title" href="#/?q=${encodeURIComponent(x.query || '')}">${esc(x.title || x.query)}</a>` : `<a class="saved-title" href="${esc(safeHref(x.url))}" data-preview="${esc(x.kind === 'video' ? '' : x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title || hostOf(x.url))}</a>`}
        ${x.text ? `<p class="saved-text">${esc(x.text)}</p>` : ''}
        ${x.kind === 'answer' && (x.sources || []).length ? `<div class="saved-src">${x.sources.slice(0, 4).map((u) => `<a class="cite" href="${esc(safeHref(u))}" data-preview="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(hostOf(u))}</a>`).join('')}</div>` : ''}
        <div class="saved-foot"><small class="muted">${esc(x.kind === 'answer' ? 'Search: ' + (x.query || '') : hostOf(x.url))}</small>
          <div class="btn-row">${x.kind === 'answer' ? `<button class="icon-btn sm" data-again="${esc(x.query || '')}" title="Search again" aria-label="Search again">${icon('refresh')}</button>` : ''}
          <button class="icon-btn sm" data-copy="${x.id}" title="Copy" aria-label="Copy">${icon('copy')}</button>
          <button class="icon-btn sm" data-del="${x.id}" title="Remove" aria-label="Remove">${icon('trash')}</button></div></div>
      </article>`;
    }).join('')}</div>`;
    $$('[data-del]', box).forEach((b) => (b.onclick = () => { const card = b.closest('.saved-card'); card.classList.add('leaving'); setTimeout(() => { saved.remove(b.dataset.del); draw(); }, 200); }));
    $$('[data-copy]', box).forEach((b) => (b.onclick = async () => { const x = saved.list().find((s) => s.id === b.dataset.copy); try { await navigator.clipboard.writeText([x.title, x.text, x.url].filter(Boolean).join('\n')); toast('Copied'); } catch (_) { toast('Could not copy', 'err'); } }));
    $$('[data-again]', box).forEach((b) => (b.onclick = () => { sessionStorage.setItem('ws2.prefill', b.dataset.again); location.hash = '#/'; }));
    $$('[data-preview]', box).forEach((a) => a.dataset.preview && (a.onclick = (e) => { if (e.ctrlKey || e.metaKey || !hooks.onPreview) return; e.preventDefault(); hooks.onPreview(a.dataset.preview); }));
  };
  $('#svFilter').oninput = (e) => { text = e.target.value.trim().toLowerCase(); draw(); };
  $$('#svKinds button').forEach((b) => (b.onclick = () => { filter = b.dataset.k; $$('#svKinds button').forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
  $('#svExport').onclick = () => saveFile('saved.csv', csv(saved.list().map((x) => ({ kind: x.kind, title: x.title, text: x.text, url: x.url, query: x.query, saved: new Date(x.at).toISOString() }))), 'text/csv');
  draw();
}

// ---------- Watch ----------
/** "৳154,999" → 154999 (null when there is no number). */
export function priceNumber(v) {
  const m = String(v || '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d)).match(/\d[\d,]*(?:\.\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}
const fmtNum = (n) => (Math.round(n * 100) / 100).toLocaleString();
/** A small line graph of the price over time, with the lowest, highest and the change. */
function priceGraph(w) {
  // older watches only kept changes: start from those
  let pts = (w.points || []).slice();
  if (!pts.length && (w.history || []).length) pts = [...w.history].reverse().map((h) => ({ at: h.at, n: priceNumber(h.value) })).filter((p) => p.n != null);
  if (pts.length < 2) return pts.length === 1 ? '<div class="pg-note muted small">The graph starts after the next check.</div>' : '';
  const W = 260, H = 64, P = 4;
  const ns = pts.map((p) => p.n), lo = Math.min(...ns), hi = Math.max(...ns);
  const t0 = pts[0].at, t1 = pts[pts.length - 1].at || t0 + 1;
  const x = (t) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
  const y = (n) => (hi === lo ? H / 2 : P + (1 - (n - lo) / (hi - lo)) * (H - 2 * P));
  const line = pts.map((p, i) => (i ? 'L' : 'M') + x(p.at).toFixed(1) + ' ' + y(p.n).toFixed(1)).join(' ');
  const area = line + ` L${x(t1).toFixed(1)} ${H} L${x(t0).toFixed(1)} ${H} Z`;
  const first = ns[0], last = ns[ns.length - 1], diff = last - first;
  const pct = first ? Math.round((diff / first) * 1000) / 10 : 0;
  const dir = diff < 0 ? 'down' : diff > 0 ? 'up' : 'same';
  return `<div class="pgraph ${dir}">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Price over time"><path class="pg-area" d="${area}"/><path class="pg-line" d="${line}"/></svg>
    <div class="pg-stats"><span>Low <b>${fmtNum(lo)}</b></span><span>High <b>${fmtNum(hi)}</b></span><span class="pg-ch">${dir === 'same' ? 'No change' : (diff < 0 ? '▼ ' : '▲ ') + fmtNum(Math.abs(diff)) + ' (' + Math.abs(pct) + '%)'}</span><span class="muted">${pts.length} checks since ${new Date(t0).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></div>
  </div>`;
}
const WKIND = { price: 'Price', text: 'Whole page', css: 'Part of the page' };
const STALE = 60 * 60 * 1000; // look again after an hour

async function checkOne(w) {
  try {
    const d = await api('/api/page', { url: w.url, action: 'watch', kind: w.kind, selector: w.selector });
    if (d.error) { watches.update(w.id, { checked: Date.now(), error: d.error }); return { w, error: d.error }; }
    const cur = watches.get(w.id);
    if (!cur) return { w };
    const first = !cur.hash;
    const changed = !first && d.hash && d.hash !== cur.hash;
    const history = changed ? [{ at: Date.now(), value: cur.value }, ...(cur.history || [])].slice(0, 20) : cur.history || [];
    // every price read is kept (one per check), so the graph shows how it moved
    const n = priceNumber(d.value);
    const points = n != null ? [...(cur.points || []), { at: Date.now(), n }].slice(-90) : cur.points || [];
    watches.update(w.id, { checked: Date.now(), error: d.note && !d.value ? d.note : '', value: d.value, hash: d.hash || cur.hash, changed: cur.changed || changed, changedAt: changed ? Date.now() : cur.changedAt, history, points, title: cur.title || '' });
    return { w, changed, value: d.value };
  } catch (err) {
    watches.update(w.id, { checked: Date.now(), error: err.message });
    return { w, error: err.message };
  }
}

/** Runs when the site opens: looks at watches not checked in the last hour, two at a time. */
export async function checkWatches({ force = false, only = null } = {}) {
  const due = watches.list().filter((w) => (only ? w.id === only : force || !w.checked || Date.now() - w.checked > STALE));
  const changed = [];
  for (let i = 0; i < due.length; i += 2) {
    const res = await Promise.all(due.slice(i, i + 2).map(checkOne));
    res.forEach((r) => r.changed && changed.push(r));
  }
  if (changed.length && !only) {
    toast(changed.length === 1 ? `Changed: ${changed[0].w.label || hostOf(changed[0].w.url)}` : `${changed.length} watched pages changed`);
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification('Web Scraper', { body: changed.map((c) => (c.w.label || hostOf(c.w.url)) + ': ' + (c.value || 'changed')).join('\n') }); } catch (_) { /* some phones only allow this from a service worker */ }
    }
  }
  return changed;
}

export function mountWatch(main) {
  const pre = sessionStorage.getItem('ws2.watchAdd') || '';
  sessionStorage.removeItem('ws2.watchAdd');
  main.innerHTML = `<div class="page">
    <header class="page-head"><div><h1>Watch</h1><p>Keep an eye on a price or a page. It looks again each time you open this site (at most once an hour) and tells you what changed.</p></div>
      <div class="btn-row"><button class="btn ghost sm" id="wCheckAll">${icon('refresh')}<span>Check all now</span></button></div></header>
    <form class="card w-add" id="wAdd">
      <div class="row2">
        <label class="field"><span>Page link</span><input class="input" id="wUrl" type="url" inputmode="url" placeholder="https://shop.example/phone" value="${esc(pre)}" required></label>
        <label class="field"><span>Name (optional)</span><input class="input" id="wLabel" placeholder="S24 Ultra price"></label>
      </div>
      <div class="field"><span>What to watch</span><div class="seg" id="wKind">${Object.entries(WKIND).map(([k, t], i) => `<button type="button" data-k="${k}" class="${i === 0 ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <label class="field hidden" id="wSelWrap"><span>CSS selector</span><input class="input" id="wSel" placeholder=".price or #stock"><small>Tip: Settings, Site rules can find selectors for you.</small></label>
      <div class="form-foot"><small class="muted" id="wNotifyNote"></small><button class="btn primary" type="submit">${icon('plus')}<span>Start watching</span></button></div>
    </form>
    <div id="wList"></div>
  </div>`;
  let kind = 'price';
  $$('#wKind button').forEach((b) => (b.onclick = () => { kind = b.dataset.k; $$('#wKind button').forEach((x) => x.classList.toggle('on', x === b)); $('#wSelWrap').classList.toggle('hidden', kind !== 'css'); }));
  const note = $('#wNotifyNote');
  if ('Notification' in window && Notification.permission === 'default') {
    note.innerHTML = `<button type="button" class="link-btn" id="wNotify">${icon('info')}Also show a phone or desktop notice</button>`;
    $('#wNotify').onclick = async () => { const p = await Notification.requestPermission(); note.textContent = p === 'granted' ? 'Notices are on.' : 'Notices stay off.'; };
  }
  $('#wAdd').onsubmit = async (e) => {
    e.preventDefault();
    const url = $('#wUrl').value.trim();
    if (!/^https?:\/\//i.test(url)) { toast('Paste a full link, starting with https://', 'err'); return; }
    if (kind === 'css' && !$('#wSel').value.trim()) { toast('Add a CSS selector', 'err'); return; }
    if (watches.list().some((w) => w.url === url && w.kind === kind)) { toast('You already watch this', 'err'); return; }
    const w = watches.add({ url, label: $('#wLabel').value.trim(), kind, selector: kind === 'css' ? $('#wSel').value.trim() : '' });
    $('#wUrl').value = ''; $('#wLabel').value = '';
    draw();
    toast('Watching. Reading the page now…');
    await checkWatches({ only: w.id });
    draw();
  };
  $('#wCheckAll').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.querySelector('span').textContent = 'Checking…';
    $$('.watch').forEach((x) => x.classList.add('busy'));
    const ch = await checkWatches({ force: true });
    b.disabled = false; b.querySelector('span').textContent = 'Check all now';
    toast(ch.length ? `${ch.length} changed` : 'No changes');
    draw();
  };
  function draw() {
    const list = watches.list();
    const box = $('#wList');
    if (!list.length) { box.innerHTML = `<div class="empty-state">${icon('clock', 'big')}<h3>Nothing watched yet</h3><p>Add a shop page to follow its price, or any page to know when it changes. You can also type /watch and a link in the chat box.</p></div>`; return; }
    box.innerHTML = `<div class="list-head"><h2>Watching</h2><span class="muted">${list.length}</span></div><div class="watch-list">${list.map((w, i) => `
      <article class="watch ${w.changed ? 'changed' : ''} ${w.error ? 'has-err' : ''}" style="--i:${i}" data-id="${w.id}">
        <img class="fav" alt="" loading="lazy" src="https://icons.duckduckgo.com/ip3/${esc(hostOf(w.url))}.ico" onerror="this.style.visibility='hidden'">
        <div class="watch-main">
          <div class="watch-top"><b>${esc(w.label || hostOf(w.url))}</b><span class="tagline">${esc(WKIND[w.kind])}${w.selector ? ' · ' + esc(w.selector) : ''}</span>${w.changed ? '<span class="badge">Changed</span>' : ''}</div>
          <div class="watch-value">${w.error ? `<span class="danger-text">${esc(w.error)}</span>` : w.value ? esc(w.value) : '<span class="muted">Not read yet</span>'}</div>
          ${w.kind === 'price' ? priceGraph(w) : ''}
          ${w.changed && (w.history || [])[0] ? `<div class="watch-was">Was: ${esc(w.history[0].value || 'empty')}</div>` : ''}
          <small class="muted">${w.checked ? 'Checked ' + timeAgo(w.checked) : 'Waiting'} · <a href="${esc(safeHref(w.url))}" target="_blank" rel="noopener noreferrer">${esc(hostOf(w.url))}</a></small>
          ${(w.history || []).length ? `<details class="more"><summary>${icon('chevronRight')}History (${w.history.length})</summary><ul class="w-hist">${w.history.map((h) => `<li><small class="muted">${timeAgo(h.at)}</small> ${esc(h.value || 'empty')}</li>`).join('')}</ul></details>` : ''}
        </div>
        <div class="watch-actions">
          ${w.changed ? `<button class="btn sm" data-seen="${w.id}">${icon('check')}<span>Seen</span></button>` : ''}
          <button class="icon-btn sm" data-check="${w.id}" title="Check now" aria-label="Check now">${icon('refresh')}</button>
          <button class="icon-btn sm" data-del="${w.id}" title="Stop watching" aria-label="Stop watching">${icon('trash')}</button>
        </div>
      </article>`).join('')}</div>`;
    $$('[data-seen]', box).forEach((b) => (b.onclick = () => { watches.update(b.dataset.seen, { changed: false }); draw(); }));
    $$('[data-check]', box).forEach((b) => (b.onclick = async () => { const card = b.closest('.watch'); card.classList.add('busy'); const r = await checkWatches({ only: b.dataset.check }); toast(r.length ? 'It changed' : 'Checked'); draw(); }));
    $$('[data-del]', box).forEach((b) => (b.onclick = async () => { if (await confirmBox('Stop watching this page?', 'Stop')) { watches.remove(b.dataset.del); draw(); } }));
  }
  draw();
  if (pre) $('#wLabel').focus();
}
