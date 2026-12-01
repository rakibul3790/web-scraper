// Draws one search result (answers, videos or links) inside a chat turn.
import { esc, hostOf, safeHref, words, highlight, saveFile, csv, settings } from './core.js';
import { icon } from './icons.js';

const fmtDur = (s) => {
  if (!s && s !== 0) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
};
const fmtDate = (d) => { const t = Date.parse(d); return Number.isNaN(t) ? '' : new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); };
const fmtViews = (n) => (!n ? '' : (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : n) + ' views');
const ext = (url, inner, cls = '') => `<a class="${cls}" href="${esc(safeHref(url))}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
const SRC_CLASS = { YouTube: 'yt', Dailymotion: 'dm', Vimeo: 'vm', 'Wikimedia Commons': 'wc' };
const LINK_ICONS = { pdf: 'fileText', document: 'fileText', image: 'image', video: 'video', audio: 'music', download: 'archive', page: 'link' };
const FACT_LABELS = {
  productName: 'Product', price: 'Price', pricesInText: 'Prices seen', availability: 'Stock', brand: 'Brand', rating: 'Rating',
  published: 'Date', eventDate: 'Event date', author: 'Author', company: 'Company', salary: 'Salary', location: 'Location', cookTime: 'Total time'
};

function meta(d) {
  const bits = [];
  if (d.mode === 'videos') bits.push(`${d.videos.length} videos`, `${d.stats.sourcesUsed} source${d.stats.sourcesUsed === 1 ? '' : 's'}`);
  else if (d.mode === 'links') bits.push(`${d.links.length}${d.total > d.links.length ? ' of ' + d.total : ''} links`, `${d.stats.pages} page${d.stats.pages === 1 ? '' : 's'} read`);
  else bits.push(`${d.stats.read} page${d.stats.read === 1 ? '' : 's'} read`);
  bits.push(d.stats.seconds + 's');
  return `<div class="r-meta">${bits.map(esc).join('<span class="dot">·</span>')}
    <details class="r-how"><summary>How it searched</summary>${howItSearched(d)}</details></div>`;
}
function howItSearched(d) {
  const rows = [];
  if (d.sources) rows.push(...d.sources.map((s) => `<li><b>${esc(s.name)}</b> ${esc(s.found)} found${s.note && !/found/.test(s.note) ? ' · ' + esc(s.note) : ''}</li>`));
  for (const s of d.searches || []) rows.push(`<li><b>${esc(s.engine || 'No engine answered')}</b> for “${esc(s.text)}”${(s.tried || []).length ? `<div class="muted">${esc(s.tried.map((t) => t.engine + ': ' + t.note).join(' · '))}</div>` : ''}</li>`);
  return rows.length ? `<ul>${rows.join('')}</ul>` : '<p class="muted">Read the links you gave.</p>';
}
function notices(d) {
  return (d.warnings || []).map((w) => `<div class="notice">${icon('info')}<span>${esc(w)}</span></div>`).join('');
}
function actions(list) {
  return `<div class="r-actions">${list.map(([kind, label]) => `<button class="chip-btn" data-dl="${kind}">${icon('download')}${esc(label)}</button>`).join('')}</div>`;
}

// ---------- answers ----------
function answers(d) {
  const ws = words(d.query).concat((d.mustWords || []).map((w) => w.toLowerCase()));
  const out = [meta(d), notices(d)];
  if (d.summary && d.summary.length) {
    out.push(`<div class="answer"><ol>${d.summary.map((s, i) => `<li style="--i:${i}">${highlight(s.text, ws)} ${ext(s.url, esc(hostOf(s.url)), 'cite')}</li>`).join('')}</ol></div>`);
  } else if (!(d.pages || []).some((p) => (p.passages || []).length)) {
    out.push('<p class="muted">No matching sentences found. Try other words, or name a site in Options.</p>');
  }
  const ok = (d.pages || []).filter((p) => p.status === 'ok');
  const ruleCols = new Set();
  ok.forEach((p) => p.rule && Object.keys(p.rule.fields || {}).forEach((k) => ruleCols.add(k)));
  const factCols = ['productName', 'price', 'rating', 'published', 'author', 'company', 'salary', 'location'].filter((k) => ok.some((p) => p.facts && p.facts[k]));
  if (ruleCols.size || factCols.length) {
    const cols = [...ruleCols, ...factCols];
    out.push(`<div class="block"><div class="block-head"><h4>Details found</h4></div><div class="table-wrap"><table class="tbl"><thead><tr><th>Page</th>${cols.map((c) => `<th>${esc(ruleCols.has(c) ? c : FACT_LABELS[c] || c)}</th>`).join('')}</tr></thead><tbody>
      ${ok.map((p) => `<tr><td>${ext(p.finalUrl || p.url, esc(hostOf(p.finalUrl || p.url)))}</td>${cols.map((c) => { let v = ruleCols.has(c) ? p.rule && p.rule.fields && p.rule.fields[c] : p.facts && p.facts[c]; if (!ruleCols.has(c) && /published|eventDate/.test(c) && fmtDate(v)) v = fmtDate(v); return `<td>${esc(Array.isArray(v) ? v.join(', ') : v || '')}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table></div></div>`);
  }
  if (d.items && d.items.length) {
    const cols = [...new Set(d.items.flatMap((it) => Object.keys(it).filter((k) => k !== '_source')))];
    out.push(`<div class="block"><div class="block-head"><h4>Items from your site rules · ${d.items.length}</h4></div><div class="table-wrap"><table class="tbl"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}<th>Source</th></tr></thead><tbody>
      ${d.items.slice(0, 100).map((it) => `<tr>${cols.map((c) => `<td>${/^https?:/.test(it[c] || '') ? ext(it[c], 'link') : esc(Array.isArray(it[c]) ? it[c].join(', ') : it[c] || '')}</td>`).join('')}<td>${ext(it._source, esc(hostOf(it._source)))}</td></tr>`).join('')}
      </tbody></table></div></div>`);
  }
  if (d.pages && d.pages.length && settings.get('showSources')) {
    out.push(`<div class="block"><div class="block-head"><h4>Sources</h4></div><div class="sources">
      ${d.pages.map((p, i) => {
        const url = p.finalUrl || p.url;
        const pass = (p.passages || []).slice(0, 2);
        return `<div class="src ${p.status === 'ok' ? '' : 'off'}" style="--i:${i}">
          <div class="src-top"><img class="fav" alt="" loading="lazy" src="https://icons.duckduckgo.com/ip3/${esc(hostOf(url))}.ico" onerror="this.style.visibility='hidden'">${ext(url, esc(p.title || hostOf(url)), 'src-title')}</div>
          <div class="src-url">${esc(hostOf(url))}${p.note ? ' · ' + esc(p.note) : ''}</div>
          ${pass.map((x) => `<p class="src-pass">${highlight(x.text, ws)}</p>`).join('')}
          ${p.status === 'ok' ? `<button class="link-btn" data-rule="${esc(url)}">${icon('wand')}Make a site rule</button>` : ''}
        </div>`;
      }).join('')}</div></div>`);
  }
  out.push(actions([['json', 'JSON'], ['passages-csv', 'Matches CSV'], ...(ruleCols.size || factCols.length ? [['details-csv', 'Details CSV']] : []), ...(d.items && d.items.length ? [['items-csv', 'Items CSV']] : [])]));
  return out.join('');
}

// ---------- videos ----------
function videos(d) {
  const ws = words(d.topic);
  const out = [meta(d), notices(d)];
  if (d.videos.length) {
    out.push(`<div class="vgrid">${d.videos.map((v, i) => {
      const thumb = safeHref(v.thumbnail) !== '#' ? `<img src="${esc(v.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
      const metaLine = [v.channel, fmtViews(v.views), fmtDate(v.date)].filter(Boolean).map(esc).join(' · ');
      const from = v.foundOn && hostOf(v.foundOn) !== hostOf(v.url) ? `<div class="v-from">on ${ext(v.foundOn, esc(hostOf(v.foundOn)))}</div>` : '';
      return `<article class="vcard" style="--i:${i}">
        <a class="v-thumb" href="${esc(safeHref(v.url))}" target="_blank" rel="noopener noreferrer"><span class="v-ph">${icon('video')}</span>${thumb}
          <span class="v-play">${icon('play')}</span>
          ${v.duration ? `<span class="v-dur">${fmtDur(v.duration)}</span>` : ''}</a>
        <div class="v-body">
          <span class="v-src ${SRC_CLASS[v.source] || ''}">${esc(v.source)}</span>
          ${ext(v.url, highlight(v.title || hostOf(v.url), ws), 'v-title')}
          ${metaLine ? `<div class="v-meta">${metaLine}</div>` : ''}${from}
        </div></article>`;
    }).join('')}</div>`);
    out.push(actions([['videos-csv', 'CSV'], ['json', 'JSON']]));
  }
  return out.join('');
}

// ---------- links ----------
function links(d, filter = 'all') {
  const ws = words((d.words || []).join(' '));
  const types = [...new Set(d.links.map((l) => l.type))];
  const list = d.links.filter((l) => filter === 'all' || l.type === filter);
  const out = [meta(d), notices(d)];
  if (d.links.length) {
    if (types.length > 1) out.push(`<div class="seg small" role="tablist">${['all', ...types].map((t) => `<button class="${filter === t ? 'on' : ''}" data-lf="${esc(t)}">${t === 'all' ? 'All' : esc(t[0].toUpperCase() + t.slice(1))} <span>${t === 'all' ? d.links.length : d.links.filter((l) => l.type === t).length}</span></button>`).join('')}</div>`);
    out.push(`<ul class="llist">${list.map((l, i) => `<li style="--i:${Math.min(i, 20)}">
      <span class="l-ic t-${esc(l.type)}">${icon(LINK_ICONS[l.type] || 'link')}</span>
      <div class="l-main">${ext(l.url, highlight(l.text || hostOf(l.url), ws), 'l-title')}<div class="l-url">${esc(l.url)}</div></div>
      <button class="icon-btn sm" data-copy="${esc(l.url)}" title="Copy link" aria-label="Copy link">${icon('copy')}</button></li>`).join('')}</ul>`);
    out.push(actions([['links-csv', 'CSV'], ['json', 'JSON']]));
  }
  const bad = (d.pages || []).filter((p) => !['ok', 'file'].includes(p.status));
  if (bad.length) out.push(`<div class="block"><div class="block-head"><h4>Pages not read</h4></div>${bad.map((p) => `<div class="small">${ext(p.url, esc(hostOf(p.url)))} <span class="muted">${esc(p.note)}</span></div>`).join('')}</div>`);
  return out.join('');
}

export function renderResult(el, d, hooks = {}) {
  if (!d) return;
  if (d.error) { el.innerHTML = `<div class="notice err">${icon('alert')}<span>${esc(d.error)}</span></div>`; return; }
  let filter = 'all';
  const draw = () => {
    el.innerHTML = d.mode === 'videos' ? videos(d) : d.mode === 'links' ? links(d, filter) : answers(d);
    el.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = () => download(d, b.dataset.dl)));
    el.querySelectorAll('[data-lf]').forEach((b) => (b.onclick = () => { filter = b.dataset.lf; draw(); }));
    el.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.innerHTML = icon('check'); setTimeout(() => (b.innerHTML = icon('copy')), 1200); } catch (_) { /* no clipboard */ } }));
    el.querySelectorAll('[data-rule]').forEach((b) => (b.onclick = () => hooks.onMakeRule && hooks.onMakeRule(b.dataset.rule)));
  };
  draw();
}

export function resultSummary(d) {
  if (!d || d.error) return d && d.error ? 'Error' : '';
  if (d.mode === 'videos') return d.videos.length + ' videos';
  if (d.mode === 'links') return d.links.length + ' links';
  return (d.summary || []).length ? 'Answer from ' + d.stats.read + ' pages' : d.stats.read + ' pages read';
}

function download(d, kind) {
  const base = 'search-' + String(d.query || d.topic || 'links').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40);
  if (kind === 'json') return saveFile(base + '.json', JSON.stringify(d, null, 2), 'application/json');
  if (kind === 'videos-csv') return saveFile(base + '-videos.csv', csv(d.videos.map((v) => ({ title: v.title, source: v.source, channel: v.channel, duration: fmtDur(v.duration), date: v.date, views: v.views, url: v.url, foundOn: v.foundOn, thumbnail: v.thumbnail }))), 'text/csv');
  if (kind === 'links-csv') return saveFile(base + '-links.csv', csv(d.links.map((l) => ({ type: l.type, text: l.text, url: l.url, foundOn: l.foundOn, external: l.external }))), 'text/csv');
  if (kind === 'items-csv') return saveFile(base + '-items.csv', csv(d.items), 'text/csv');
  if (kind === 'passages-csv') {
    const rows = [];
    d.pages.forEach((p) => (p.passages || []).forEach((x) => rows.push({ page: p.title, url: p.finalUrl || p.url, section: x.section, text: x.text, score: x.score })));
    return saveFile(base + '-matches.csv', csv(rows), 'text/csv');
  }
  if (kind === 'details-csv') {
    const rows = d.pages.filter((p) => p.status === 'ok').map((p) => ({ url: p.finalUrl || p.url, title: p.title, ...(p.facts || {}), ...((p.rule && p.rule.fields) || {}) }));
    return saveFile(base + '-details.csv', csv(rows), 'text/csv');
  }
}
