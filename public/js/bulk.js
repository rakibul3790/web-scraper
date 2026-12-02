// Bulk search: many searches or page links, one per line, into one file.
import { $, $$, esc, api, settings, store, toast, hostOf, safeHref, saveFile } from './core.js';
import { icon } from './icons.js';
import { makeXlsx, rowsCsv } from './xlsx.js';

const MAX = 40;
const MODES = [['auto', 'Auto'], ['answers', 'Answers'], ['videos', 'Videos'], ['links', 'Links'], ['news', 'News'], ['images', 'Pictures'], ['watch', 'Watch online']];
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s);
let state = null; // { lines, mode, count, rows: [{ q, status, result, error }] }
let ctrl = null;

/** The main finds of one result as plain rows: [title, link, site, detail]. */
export function flatRows(d) {
  if (!d || d.error) return [];
  const site = (u) => hostOf(u || '');
  switch (d.mode) {
    case 'videos': return (d.videos || []).map((v) => [v.title, v.url, v.source, [v.channel, v.duration ? Math.round(v.duration / 60) + ' min' : ''].filter(Boolean).join(' · ')]);
    case 'links': return (d.links || []).map((l) => [l.text || l.url, l.url, site(l.url), l.type]);
    case 'watch': return [...(d.watch || []).map((w) => [w.title, w.url, w.site, [w.kind, w.episodeFound ? 'episode named' : '', w.hasPlayer ? 'player' : ''].filter(Boolean).join(' · ')]), ...(d.videos || []).map((v) => [v.title, v.url, v.source, 'video'])];
    case 'news': return (d.news || []).map((n) => [n.title, n.url, n.source, n.date ? String(n.date).slice(0, 10) : '']);
    case 'images': return (d.images || []).map((m) => [m.title, m.full, m.source, [m.width && m.height ? m.width + '×' + m.height : '', m.license].filter(Boolean).join(' · ')]);
    case 'compare': return (d.rows || []).map((r) => [r.label, '', '', r.values.map((v) => v || '—').join(' | ')]);
    default: {
      const rows = (d.summary || []).map((s) => [s.text, s.url, site(s.url), (s.alsoOn || []).length ? 'also on ' + s.alsoOn.length + ' sites' : '']);
      return rows.length ? rows : (d.web || []).map((w) => [w.title, w.url, site(w.url), w.snippet || '']);
    }
  }
}

export function mountBulk(main) {
  const s = state || { lines: '', mode: 'auto', count: '10', rows: [] };
  main.innerHTML = `<div class="page bulk">
    <header class="page-head"><div><h1>Bulk search</h1><p>Type many searches or paste page links, one per line. They run two at a time and everything lands in one Excel, CSV or PDF file.</p></div></header>
    <form class="card" id="bForm">
      <label class="field"><span>Searches or links <small class="muted" id="bCount"></small></span>
        <textarea class="input" id="bText" rows="7" placeholder="Galaxy S24 Ultra price in Bangladesh&#10;Lionel Messi&#10;https://example.com/page">${esc(s.lines)}</textarea></label>
      <div class="field"><span>Kind of results</span><div class="seg" id="bMode">${MODES.map(([k, t]) => `<button type="button" data-v="${k}" class="${k === s.mode ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <div class="field"><span>Results each</span><div class="seg" id="bNum">${['5', '10', '20'].map((k) => `<button type="button" data-v="${k}" class="${k === s.count ? 'on' : ''}">${k}</button>`).join('')}</div></div>
      <div class="form-foot"><small class="muted">Links are read directly. Up to ${MAX} lines.</small>
        <div class="btn-row"><button class="btn ghost hidden" type="button" id="bStop">${icon('stop')}<span>Stop</span></button><button class="btn primary" type="submit" id="bRun">${icon('zap')}<span>Run all</span></button></div></div>
    </form>
    <div id="bOut"></div>
  </div>`;
  state = s;
  const lines = () => $('#bText').value.split('\n').map((x) => x.trim()).filter(Boolean);
  const count = () => { const n = lines().length; $('#bCount').textContent = n ? `· ${Math.min(n, MAX)} line${n === 1 ? '' : 's'}${n > MAX ? ` (only the first ${MAX} run)` : ''}` : ''; };
  $('#bText').addEventListener('input', () => { state.lines = $('#bText').value; count(); });
  count();
  $$('#bMode [data-v], #bNum [data-v]').forEach((b) => (b.onclick = () => {
    $$('[data-v]', b.parentElement).forEach((x) => x.classList.toggle('on', x === b));
    if (b.parentElement.id === 'bMode') state.mode = b.dataset.v; else state.count = b.dataset.v;
  }));
  $('#bStop').onclick = () => { if (ctrl) ctrl.abort(); };
  $('#bForm').onsubmit = (e) => { e.preventDefault(); run([...new Set(lines())].slice(0, MAX)); };
  drawOut();
}

async function run(list) {
  if (!list.length) { toast('Type at least one search or link', 'err'); return; }
  if (ctrl) return;
  ctrl = new AbortController();
  const signal = ctrl.signal;
  state.rows = list.map((q) => ({ q, status: 'wait' }));
  $('#bRun').disabled = true; $('#bStop').classList.remove('hidden');
  drawOut();
  const base = settings.all();
  let next = 0;
  const worker = async () => {
    while (next < state.rows.length && !signal.aborted) {
      const row = state.rows[next++];
      row.status = 'run'; drawOut();
      const url = isUrl(row.q);
      const body = {
        query: url ? '' : row.q, urls: url ? [row.q] : [],
        mode: url && !['links', 'answers'].includes(state.mode) ? 'answers' : state.mode,
        count: state.count, maxPages: base.maxPages, sources: base.sources, length: base.length, since: base.since, lang: base.lang,
        rules: store.get('siteRules', {})
      };
      try { row.result = await api('/api/search', body, signal); row.status = row.result.error ? 'err' : 'ok'; row.error = row.result.error; }
      catch (err) { row.status = 'err'; row.error = err.name === 'AbortError' ? 'Stopped' : err.message; }
      drawOut();
    }
  };
  await Promise.all([worker(), worker()]);
  state.rows.forEach((r) => { if (r.status === 'wait' || r.status === 'run') { r.status = 'err'; r.error = 'Stopped'; } });
  ctrl = null;
  if ($('#bRun')) { $('#bRun').disabled = false; $('#bStop').classList.add('hidden'); }
  drawOut();
  const ok = state.rows.filter((r) => r.status === 'ok').length;
  toast(`${ok} of ${state.rows.length} done`);
}

function drawOut() {
  const box = $('#bOut');
  if (!box || !state) return;
  const rows = state.rows;
  if (!rows.length) { box.innerHTML = ''; return; }
  const done = rows.filter((r) => r.status === 'ok' || r.status === 'err').length;
  const pct = Math.round((done / rows.length) * 100);
  const finished = done === rows.length;
  box.innerHTML = `<div class="card bulk-out">
    <div class="b-top"><b>${finished ? `Done: ${rows.filter((r) => r.status === 'ok').length} of ${rows.length} worked` : `${done} of ${rows.length} done`}</b>
      ${finished ? `<div class="btn-row"><button class="chip-btn" data-bx="xlsx">${icon('sheet')}<span>Excel</span></button><button class="chip-btn" data-bx="csv">${icon('fileText')}<span>CSV</span></button><button class="chip-btn" data-bx="pdf">${icon('printer')}<span>PDF</span></button></div>` : ''}</div>
    <div class="progress"><i style="width:${pct}%"></i></div>
    <ol class="b-list">${rows.map((r, i) => {
      const found = flatRows(r.result);
      const top = found[0];
      const st = { wait: `<span class="b-st">${icon('clock')}</span>`, run: '<span class="b-st run"><span class="dots"><i></i><i></i><i></i></span></span>', ok: `<span class="b-st ok">${icon('check')}</span>`, err: `<span class="b-st err">${icon('alert')}</span>` }[r.status];
      return `<li>${st}<div class="b-body"><div class="b-q">${i + 1}. ${esc(r.q)}</div>
        ${r.status === 'ok' ? `<div class="b-meta">${found.length} found${top ? ` · <a href="${esc(safeHref(top[1]))}" target="_blank" rel="noopener noreferrer">${esc(String(top[0]).slice(0, 90))}</a>` : ''}</div>` : r.status === 'err' ? `<div class="b-meta err">${esc(r.error || 'Failed')}</div>` : ''}
      </div></li>`;
    }).join('')}</ol></div>`;
  $$('[data-bx]', box).forEach((b) => (b.onclick = () => exportBulk(b.dataset.bx)));
}

function exportBulk(kind) {
  const head = ['Search', '#', 'Title or text', 'Link', 'Site', 'Details'];
  const all = [head];
  const sheets = [];
  state.rows.forEach((r) => {
    const found = flatRows(r.result);
    if (!found.length) all.push([r.q, '', r.error || 'Nothing found', '', '', '']);
    found.forEach((f, i) => all.push([r.q, i + 1, ...f]));
    if (found.length) sheets.push({ name: r.q.replace(/^https?:\/\//, '').slice(0, 28), header: true, rows: [['#', 'Title or text', 'Link', 'Site', 'Details'], ...found.map((f, i) => [i + 1, ...f])] });
  });
  const name = 'bulk-search-' + new Date().toISOString().slice(0, 10);
  if (kind === 'csv') return saveFile(name + '.csv', rowsCsv(all), 'text/csv');
  if (kind === 'xlsx') {
    const blob = makeXlsx([{ name: 'All results', header: true, rows: all }, ...sheets.slice(0, 30)]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name + '.xlsx'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    return;
  }
  import('./results.js').then((m) => m.printSheets('Bulk search', [{ name: 'All results', rows: all }], null));
}

