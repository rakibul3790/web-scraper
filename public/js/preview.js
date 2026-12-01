// A sheet that shows a page without leaving the app: a short preview and the tables on it.
import { $, $$, esc, api, hostOf, safeHref, saveFile, toast, saved } from './core.js';
import { icon } from './icons.js';
import { makeXlsx, rowsCsv } from './xlsx.js';

let sheet = null;
let current = null; // { url, tab, preview, tables }
let ctrl = null;

function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement('div');
  sheet.className = 'sheet-wrap';
  sheet.innerHTML = `<div class="sheet-scrim" data-close></div>
    <aside class="sheet" role="dialog" aria-modal="true" aria-label="Page preview">
      <div class="sheet-grip" data-close></div>
      <header class="sheet-head">
        <img class="fav" alt="" id="pvFav">
        <div class="grow"><b id="pvHost"></b><small id="pvUrl"></small></div>
        <button class="icon-btn" data-close aria-label="Close">${icon('x')}</button>
      </header>
      <div class="seg sheet-tabs" role="tablist"><button data-tab="preview">${icon('globe')}<span>Preview</span></button><button data-tab="tables">${icon('database')}<span>Tables</span><span id="pvCount"></span></button></div>
      <div class="sheet-body" id="pvBody"></div>
      <footer class="sheet-foot">
        <button class="btn ghost sm" id="pvSave" title="Save" aria-label="Save">${icon('star')}<span>Save</span></button>
        <button class="btn ghost sm" id="pvWatch" title="Watch this page" aria-label="Watch this page">${icon('clock')}<span>Watch</span></button>
        <button class="btn ghost sm" id="pvCopy" title="Copy link" aria-label="Copy link">${icon('copy')}<span>Copy link</span></button>
        <a class="btn primary sm" id="pvOpen" target="_blank" rel="noopener noreferrer">${icon('external')}<span>Open site</span></a>
      </footer>
    </aside>`;
  sheet.inert = true;
  document.body.appendChild(sheet);
  $$('[data-close]', sheet).forEach((el) => (el.onclick = closePreview));
  $$('[data-tab]', sheet).forEach((b) => (b.onclick = () => show(b.dataset.tab)));
  $('#pvCopy', sheet).onclick = async () => { try { await navigator.clipboard.writeText(current.url); toast('Link copied'); } catch (_) { toast('Could not copy', 'err'); } };
  $('#pvSave', sheet).onclick = () => {
    if (saved.has(current.url)) { saved.removeUrl(current.url); toast('Removed from Saved'); }
    else { const p = current.preview || {}; saved.add({ kind: 'page', url: current.url, title: p.title || hostOf(current.url), text: p.description || (p.paragraphs || [])[0] || '' }); toast('Saved'); }
    drawSave();
  };
  $('#pvWatch', sheet).onclick = () => { sessionStorage.setItem('ws2.watchAdd', current.url); closePreview(); location.hash = '#/watch'; };
  // swipe down to close on phones
  let y0 = null;
  const s = $('.sheet', sheet);
  $('.sheet-head', sheet).addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  $('.sheet-head', sheet).addEventListener('touchmove', (e) => { if (y0 == null) return; const dy = Math.max(0, e.touches[0].clientY - y0); s.style.transform = `translateY(${dy}px)`; }, { passive: true });
  $('.sheet-head', sheet).addEventListener('touchend', (e) => { const dy = e.changedTouches[0].clientY - (y0 || 0); s.style.transform = ''; y0 = null; if (dy > 90) closePreview(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet.classList.contains('open')) closePreview(); });
  return sheet;
}

function drawSave() {
  const on = saved.has(current.url);
  $('#pvSave', sheet).innerHTML = `${icon('star')}<span>${on ? 'Saved' : 'Save'}</span>`;
  $('#pvSave', sheet).classList.toggle('on', on);
}

export function openPreview(url, tab = 'preview') {
  if (!/^https?:\/\//i.test(url || '')) return;
  ensure();
  current = { url, tab, preview: null, tables: null };
  $('#pvHost', sheet).textContent = hostOf(url);
  $('#pvUrl', sheet).textContent = url;
  $('#pvFav', sheet).src = 'https://icons.duckduckgo.com/ip3/' + hostOf(url) + '.ico';
  $('#pvFav', sheet).onerror = function () { this.style.visibility = 'hidden'; };
  $('#pvOpen', sheet).href = safeHref(url);
  $('#pvCount', sheet).textContent = '';
  drawSave();
  sheet.inert = false;
  document.documentElement.classList.add('sheet-on');
  requestAnimationFrame(() => sheet.classList.add('open'));
  show(tab);
}

export function closePreview() {
  if (!sheet) return;
  if (ctrl) ctrl.abort();
  sheet.classList.remove('open');
  sheet.inert = true;
  document.documentElement.classList.remove('sheet-on');
}

function loading(text) {
  return `<div class="working"><span class="dots"><i></i><i></i><i></i></span><span>${esc(text)}</span></div><div class="skel"><i></i><i></i><i class="short"></i><i></i><i class="short"></i></div>`;
}

async function show(tab) {
  current.tab = tab;
  $$('[data-tab]', sheet).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const body = $('#pvBody', sheet);
  const key = tab === 'tables' ? 'tables' : 'preview';
  if (current[key]) return draw();
  body.innerHTML = loading(tab === 'tables' ? 'Looking for tables…' : 'Opening the page…');
  if (ctrl) ctrl.abort();
  ctrl = new AbortController();
  const url = current.url;
  try {
    // One read of the page fills both tabs, so a busy site is asked only once.
    const d = await api('/api/page', { url, action: 'both' }, ctrl.signal);
    if (current.url !== url) return;
    current.preview = d;
    current.tables = d.error ? d : { url: d.url, tables: d.tables || [] };
    if (!d.error) $('#pvCount', sheet).textContent = (d.tables || []).length || '';
    if (current.tab === tab) draw();
  } catch (err) {
    if (err.name === 'AbortError') return;
    body.innerHTML = `<div class="notice err">${icon('alert')}<span>${esc(err.message)}</span></div>`;
  }
}

function draw() {
  const body = $('#pvBody', sheet);
  body.classList.remove('fade-in'); void body.offsetWidth; body.classList.add('fade-in');
  if (current.tab === 'tables') return drawTables(body, current.tables);
  const p = current.preview;
  if (p.error) { body.innerHTML = errorBox(p.error); return; }
  body.innerHTML = `${p.image ? `<div class="pv-img"><img src="${esc(p.image)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"></div>` : ''}
    <h2 class="pv-title">${esc(p.title || hostOf(current.url))}</h2>
    ${p.description ? `<p class="pv-desc">${esc(p.description)}</p>` : ''}
    ${p.price || p.published ? `<div class="pv-facts">${p.price ? `<span>${icon('tag')}${esc(p.price)}</span>` : ''}${p.published ? `<span>${icon('clock')}${esc(String(p.published).slice(0, 10))}</span>` : ''}</div>` : ''}
    ${(p.headings || []).length ? `<div class="pv-heads">${p.headings.slice(0, 6).map((h) => `<span>${esc(h)}</span>`).join('')}</div>` : ''}
    ${(p.paragraphs || []).map((x, i) => `<p class="pv-p" style="--i:${i}">${esc(x)}</p>`).join('') || '<p class="muted">No readable text on this page.</p>'}
    ${(p.tables || []).length ? `<button class="chip-btn pv-tables" data-go-tables>${icon('database')}${p.tables.length} table${p.tables.length === 1 ? '' : 's'} on this page</button>` : ''}`;
  const g = $('[data-go-tables]', body);
  if (g) g.onclick = () => show('tables');
}

function errorBox(msg) {
  return `<div class="notice err">${icon('alert')}<span>${esc(msg)}</span></div><p class="muted small">You can still open the site with the button below.</p>`;
}

function drawTables(body, d) {
  if (d.error) { body.innerHTML = errorBox(d.error); return; }
  if (!d.tables.length) { body.innerHTML = `<div class="empty-state">${icon('database', 'big')}<h3>No tables here</h3><p>This page has no tables made of rows and columns.</p></div>`; return; }
  const base = 'tables-' + hostOf(current.url).replace(/[^a-z0-9]+/gi, '-');
  body.innerHTML = `<div class="tb-all"><span class="muted small">${d.tables.length} table${d.tables.length === 1 ? '' : 's'} found</span><div class="btn-row"><button class="btn sm" data-all="xlsx">${icon('download')}<span>All as Excel</span></button></div></div>
    ${d.tables.map((t, i) => `<section class="tb" style="--i:${i}">
      <div class="tb-head"><b>${esc(t.caption || 'Table ' + (i + 1))}</b><small class="muted">${t.rows.length} rows · ${t.rows[0].length} columns</small>
        <div class="btn-row"><button class="btn ghost sm" data-csv="${i}">CSV</button><button class="btn ghost sm" data-xlsx="${i}">Excel</button><button class="icon-btn sm" data-copyt="${i}" title="Copy table" aria-label="Copy table">${icon('copy')}</button></div></div>
      <div class="table-wrap"><table class="tbl">${t.rows.slice(0, 30).map((r, ri) => `<tr>${r.map((c) => (ri === 0 && t.header ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join('')}</tr>`).join('')}</table></div>
      ${t.rows.length > 30 ? `<small class="muted">Showing 30 of ${t.rows.length} rows. Downloads have them all.</small>` : ''}
    </section>`).join('')}`;
  const sheetOf = (t, i) => ({ name: t.caption || 'Table ' + (i + 1), rows: t.rows, header: t.header });
  $$('[data-csv]', body).forEach((b) => (b.onclick = () => { const i = +b.dataset.csv; saveFile(`${base}-${i + 1}.csv`, rowsCsv(d.tables[i].rows), 'text/csv'); }));
  $$('[data-xlsx]', body).forEach((b) => (b.onclick = () => { const i = +b.dataset.xlsx; saveFile(`${base}-${i + 1}.xlsx`, makeXlsx([sheetOf(d.tables[i], i)]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }));
  $$('[data-copyt]', body).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(d.tables[+b.dataset.copyt].rows.map((r) => r.join('\t')).join('\n')); toast('Table copied. Paste it into Excel or Sheets.'); } catch (_) { toast('Could not copy', 'err'); } }));
  $('[data-all]', body).onclick = () => saveFile(base + '.xlsx', makeXlsx(d.tables.map(sheetOf)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
