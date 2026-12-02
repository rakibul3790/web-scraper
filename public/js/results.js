// Draws one search result (answers, videos or links) inside a chat turn.
import { esc, hostOf, safeHref, words, highlight, saveFile, csv, settings, saved, toast, store, timeAgo } from './core.js';
import { makeXlsx, rowsCsv } from './xlsx.js';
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
  else if (d.mode === 'watch') bits.push(`${d.watch.length} place${d.watch.length === 1 ? '' : 's'} to watch`, `${(d.videos || []).length} videos`, `${d.stats.pages} page${d.stats.pages === 1 ? '' : 's'} checked`);
  else if (d.mode === 'news') bits.push(`${d.news.length} stories`, `${d.stats.sites} site${d.stats.sites === 1 ? '' : 's'}`);
  else if (d.mode === 'images') bits.push(`${d.images.length} pictures`, `${new Set(d.images.map((i) => i.source)).size} sources`);
  else if (d.mode === 'compare') bits.push(`${d.items.length} compared`, `${d.rows.length} facts`);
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
  const ref = d.refined ? `<div class="notice refine">${icon('filter')}<span><b>${esc(d.refined.label)}</b>: kept ${d.refined.kept} of ${d.refined.total} from your last results. No new search.</span></div>` : '';
  return ref + filterLine(d) + (d.warnings || []).map((w) => `<div class="notice">${icon('info')}<span>${esc(w)}</span></div>`).join('');
}
const SINCE_TXT = { day: 'today', week: 'this week', month: 'this month', year: 'this year' };
/** One line: which name filter ran and how many results it dropped. */
function filterLine(d) {
  const f = d.filter;
  if (!f) return '';
  const dr = f.dropped || {};
  const total = (dr.name || 0) + (dr.date || 0) + (dr.excluded || 0) + (dr.site || 0);
  const names = (f.names || []).map((n) => '“' + n + '”').join(', ');
  if (!names && !total) return '';
  const why = [];
  if (dr.name) why.push(`${dr.name} without ${f.exact ? 'the exact name' : 'the name'}`);
  if (dr.date) why.push(`${dr.date} older than ${SINCE_TXT[f.since] || 'your date'}`);
  if (dr.excluded) why.push(`${dr.excluded} with a word you left out`);
  if (dr.site) why.push(`${dr.site} from sites you blocked or didn't choose`);
  const head = names ? `Only results about ${names}${f.exact ? ' (exact)' : ''}${f.guessed ? ', taken from your words' : ''}.` : '';
  const tail = total ? ` ${total} result${total === 1 ? '' : 's'} dropped: ${why.join(', ')}.` : names ? ' Nothing was dropped.' : '';
  return `<div class="drop-line">${icon(names ? 'target' : 'ban')}<span>${esc((head + tail).trim())}</span></div>`;
}
const matchBadge = (m, weak) => (m == null ? '' : `<span class="match ${weak ? 'm-lo' : m >= 75 ? 'm-hi' : m >= 45 ? 'm-mid' : 'm-lo'}" title="How well this fits your words${weak ? ': weak match' : ''}">${m}% match</span>`);
const TRUST_TXT = { reference: 'reference', news: 'news', sport: 'sport', tech: 'tech', shop: 'shop', video: 'video', official: 'official' };
const trustBadge = (t) => (t ? `<span class="trust" title="A well-known ${esc(TRUST_TXT[t] || '')} site">${icon('shield')}<span>Known site</span></span>` : '');
const fav = (url) => `<img class="fav" alt="" loading="lazy" src="https://icons.duckduckgo.com/ip3/${esc(hostOf(url))}.ico" onerror="this.style.visibility='hidden'">`;
const alsoOn = (list) => (list && list.length ? `<span class="also">also on ${list.slice(0, 4).map((u) => ext(u, esc(hostOf(u)), 'cite')).join(' ')}${list.length > 4 ? ' +' + (list.length - 4) : ''}</span>` : '');

function actions(list, d) {
  const share = d && d.mode !== 'links' ? `<button class="chip-btn" data-act="save">${icon('star')}<span>${savedAnswer(d) ? 'Saved' : 'Save'}</span></button>
    <button class="chip-btn" data-act="copy">${icon('copy')}<span>Copy</span></button>
    <button class="chip-btn" data-act="share">${icon('upload')}<span>Share</span></button><span class="r-sep"></span>` : '';
  const extra = list.filter(([k]) => k !== 'json');
  return `<div class="r-actions">${share}<div class="menu-wrap exp-wrap"><button class="chip-btn" data-exp-open>${icon('download')}<span>Export</span>${icon('chevronDown', 'chev')}</button>
    <div class="menu exp-menu" role="menu">
      <button role="menuitem" data-exp="xlsx">${icon('sheet')}<span><b>Excel</b><small>Every table in one .xlsx file</small></span></button>
      <button role="menuitem" data-exp="csv">${icon('fileText')}<span><b>CSV</b><small>The main list, opens in Excel or Sheets</small></span></button>
      <button role="menuitem" data-exp="pdf">${icon('printer')}<span><b>PDF</b><small>Opens the print window: choose “Save as PDF”</small></span></button>
      <button role="menuitem" data-exp="json">${icon('database')}<span><b>JSON</b><small>Everything, for programs</small></span></button>
      ${extra.map(([kind, label]) => `<button role="menuitem" data-dl="${kind}">${icon('download')}<span><b>${esc(label)}</b><small>Extra table</small></span></button>`).join('')}
    </div></div></div>`;
}
const star = (url, title, kind, extra = '') => `<button class="star-btn ${saved.has(url) ? 'on' : ''}" data-star="${esc(url)}" data-title="${esc(title)}" data-kind="${kind}" ${extra} title="Save" aria-label="Save">${icon('star')}</button>`;
const savedAnswer = (d) => saved.list().some((x) => x.kind === 'answer' && x.url === answerKey(d));
const answerKey = (d) => 'q:' + String(d.query || d.topic || '').toLowerCase() + ':' + (d.mode || '');

/** Plain text of a result, for Copy and Share. */
export function resultText(d, question) {
  const lines = [question || d.query || d.topic || ''];
  if (d.mode === 'videos') d.videos.slice(0, 10).forEach((v, i) => lines.push(`${i + 1}. ${v.title} — ${v.url}`));
  else if (d.mode === 'watch') { d.watch.slice(0, 10).forEach((w, i) => lines.push(`${i + 1}. ${w.title} (${w.site}) — ${w.url}`)); (d.videos || []).slice(0, 5).forEach((v) => lines.push(`▶ ${v.title} — ${v.url}`)); }
  else if (d.mode === 'news') d.news.slice(0, 10).forEach((n, i) => lines.push(`${i + 1}. ${n.title} (${n.source}) — ${n.url}`));
  else if (d.mode === 'images') d.images.slice(0, 12).forEach((m, i) => lines.push(`${i + 1}. ${m.title || 'Picture'} — ${m.full}`));
  else if (d.mode === 'compare') { lines.push(d.items.join(' vs ')); d.rows.forEach((r) => lines.push(`${r.label}: ${r.values.map((v) => v || '—').join(' | ')}`)); }
  else {
    (d.summary || []).forEach((x, i) => lines.push(`${i + 1}. ${x.text} (${hostOf(x.url)})`));
    const src = [...new Set((d.summary || []).map((x) => x.url))];
    if (src.length) lines.push('', 'Sources:', ...src);
  }
  return lines.join('\n');
}

/** "Also look on" links that open the same words on big search sites. */
function lookOnRow(q, thin) {
  if (!q) return '';
  const look = [
    ['Google', 'https://www.google.com/search?q=' + encodeURIComponent(q)],
    ['Bing', 'https://www.bing.com/search?q=' + encodeURIComponent(q)],
    ['DuckDuckGo', 'https://duckduckgo.com/?q=' + encodeURIComponent(q)],
    ['YouTube', 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q)]
  ];
  const note = thin ? `<p class="look-note">${icon('info')}<span>Few web pages came back from the free search sources this time. These open the same words on a big search site.</span></p>` : '';
  return `<div class="look-wrap${thin ? ' thin' : ''}">${note}<div class="look-on">${icon('search')}<span>Also look on</span>${look.map(([n, u]) => `<a class="chip-btn" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}${icon('external')}</a>`).join('')}</div></div>`;
}

// ---------- answers ----------
function answers(d) {
  const ws = words(d.query).concat((d.mustWords || []).map((w) => w.toLowerCase()), words(((d.filter && d.filter.names) || []).join(' ')));
  const out = [meta(d), notices(d)];
  if (d.profile) out.push(profileCard(d.profile));
  if (d.summary && d.summary.length) {
    out.push(`<div class="answer"><ol>${d.summary.map((s, i) => `<li style="--i:${i}">${highlight(s.text, ws)} ${ext(s.url, esc(hostOf(s.url)), 'cite')}${s.trust ? icon('shield', 'tmark') : ''}${alsoOn(s.alsoOn)}</li>`).join('')}</ol></div>`);
  } else if ((d.pages || []).length && !(d.pages || []).some((p) => (p.passages || []).length)) {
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
          <div class="src-top"><img class="fav" alt="" loading="lazy" src="https://icons.duckduckgo.com/ip3/${esc(hostOf(url))}.ico" onerror="this.style.visibility='hidden'">${ext(url, esc(p.title || hostOf(url)), 'src-title')}${star(url, p.title || hostOf(url), 'page')}</div>
          <div class="src-url">${p.status === 'ok' ? matchBadge(p.match, p.weak) : ''}${trustBadge(p.trust)}${esc(hostOf(url))}${p.weak ? ' · Weak match' : ''}${p.note ? ' · ' + esc(p.note) : ''}</div>
          ${pass.map((x) => `<p class="src-pass">${highlight(x.text, ws)}</p>`).join('')}
          ${p.status === 'ok' ? `<button class="link-btn" data-rule="${esc(url)}">${icon('wand')}Make a site rule</button>` : ''}
        </div>`;
      }).join('')}</div></div>`);
  }
  if (d.web && d.web.length) out.push(webList(d.web, ws, 'Web results', true));
  // The free sources can be thin for shop prices and fresh pages: one tap opens the same question elsewhere.
  const thin = !(d.summary && d.summary.length) || (d.web || []).filter((w) => !/wikipedia\.org/.test(hostOf(w.url))).length < 3;
  out.push(lookOnRow(d.query, thin));
  out.push(actions([['json', 'JSON'], ['passages-csv', 'Matches CSV'], ...(ruleCols.size || factCols.length ? [['details-csv', 'Details CSV']] : []), ...(d.items && d.items.length ? [['items-csv', 'Items CSV']] : [])], d));
  return out.join('');
}

// ---------- videos ----------
function videos(d) {
  const ws = words(d.topic).concat(words(((d.filter && d.filter.names) || []).join(' ')));
  const out = [meta(d), notices(d)];
  if (d.videos.length) {
    out.push(videoGrid(d.videos, ws));
    out.push(actions([['videos-csv', 'CSV'], ['json', 'JSON']], d));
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
      <div class="l-main">${ext(l.url, highlight(l.text || hostOf(l.url), ws), 'l-title')}<div class="l-url">${matchBadge(l.match)}${trustBadge(l.trust)}${esc(l.url)}</div></div>
      ${star(l.url, l.text || hostOf(l.url), 'link')}<button class="icon-btn sm" data-copy="${esc(l.url)}" title="Copy link" aria-label="Copy link">${icon('copy')}</button></li>`).join('')}</ul>`);
    out.push(actions([['links-csv', 'CSV'], ['json', 'JSON']]));
  }
  const bad = (d.pages || []).filter((p) => !['ok', 'file'].includes(p.status));
  if (bad.length) out.push(`<div class="block"><div class="block-head"><h4>Pages not read</h4></div>${bad.map((p) => `<div class="small">${ext(p.url, esc(hostOf(p.url)))} <span class="muted">${esc(p.note)}</span></div>`).join('')}</div>`);
  return out.join('');
}

// ---------- web results (like a normal search page) ----------
function webList(list, ws, title, folded) {
  const body = `<ul class="wlist">${list.map((w, i) => `<li style="--i:${Math.min(i, 12)}">
      <div class="w-site">${fav(w.url)}<span>${esc(hostOf(w.url))}</span>${trustBadge(w.trust)}</div>
      ${ext(w.url, highlight(w.title || hostOf(w.url), ws), 'w-title l-title')}
      ${w.snippet ? `<p class="w-snip">${highlight(w.snippet, ws)}</p>` : ''}</li>`).join('')}</ul>`;
  return folded
    ? `<details class="block web-block"><summary class="block-head"><h4>${esc(title)} · ${list.length}</h4>${icon('chevronDown', 'chev')}</summary>${body}</details>`
    : `<div class="block"><div class="block-head"><h4>${esc(title)}</h4></div>${body}</div>`;
}

// ---------- profile card (Wikipedia) ----------
function profileCard(p) {
  const img = safeHref(p.image) !== '#' ? `<img class="pf-img" src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  const facts = (p.facts || []).slice(0, 10);
  return `<article class="profile">
    <div class="pf-top">${img}<div class="pf-head"><h3>${esc(p.title)}</h3>${p.description ? `<p class="pf-desc">${esc(p.description)}</p>` : ''}</div></div>
    ${p.extract ? `<p class="pf-text">${esc(p.extract)}</p>` : ''}
    ${facts.length ? `<dl class="pf-facts">${facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>` : ''}
    ${(p.facts || []).length > 10 ? `<details class="pf-more"><summary>All ${p.facts.length} facts</summary><dl class="pf-facts">${p.facts.slice(10).map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl></details>` : ''}
    <div class="pf-src">${icon('bookOpen')}<span>From</span>${ext(p.url, 'Wikipedia', 'cite')}</div>
  </article>`;
}

// ---------- watch pages (episodes and films) ----------
const KIND_TXT = { official: 'Official', player: 'Has a player', video: 'Video site', info: 'Info page', page: 'Web page' };
function watchView(d) {
  const ws = words(d.show).concat(d.episode != null ? [String(d.episode)] : []);
  const out = [meta(d), notices(d)];
  const showName = d.showLatin || d.show;
  const head = d.episode != null ? `${showName}${d.season != null ? ' · Season ' + d.season : ''} · Episode ${d.episode}` : showName + (d.kind === 'movie' ? ' · Film' : '');
  out.push(`<div class="w-head">${icon('tv')}<b>${esc(head)}</b>${d.dropped ? `<span class="muted small">${d.dropped} page${d.dropped === 1 ? '' : 's'} for other episodes left out</span>` : ''}</div>`);
  const ei = d.episodeInfo;
  if (ei) {
    const when = ei.date && !Number.isNaN(Date.parse(ei.date)) ? new Date(ei.date).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : ei.date;
    out.push(`<div class="ep-card"><div class="ep-num">${esc(d.episode)}</div><div class="ep-main"><b>“${esc(ei.title)}”</b>
      <small>${[ei.inSeason != null && d.season == null ? 'Episode ' + ei.inSeason + ' of its season' : '', when ? 'First shown ' + when : ''].filter(Boolean).map(esc).join(' · ')}</small>
      ${ei.summary ? `<p>${esc(ei.summary)}</p>` : ''}<span class="pf-src">${icon('bookOpen')}<span>From</span>${ext(ei.url, 'Wikipedia', 'cite')}</span></div></div>`);
  }
  const showQ = d.showLatin || d.show;
  const lookQ = d.episode != null ? `${showQ}${d.season != null ? ' season ' + d.season : ''} episode ${d.episode}` : showQ + (d.kind === 'movie' ? ' full movie' : '');
  const found = (d.watch || []).some((w) => w.episodeFound);
  const look = [
    ['Google', 'https://www.google.com/search?q=' + encodeURIComponent(lookQ + ' watch online')],
    ['Google Videos', 'https://www.google.com/search?tbm=vid&q=' + encodeURIComponent(lookQ)],
    ['YouTube', 'https://www.youtube.com/results?search_query=' + encodeURIComponent(lookQ)],
    ['Dailymotion', 'https://www.dailymotion.com/search/' + encodeURIComponent(lookQ) + '/videos'],
    ['Internet Archive', 'https://archive.org/search?query=' + encodeURIComponent(lookQ)]
  ];
  // When no page here names the episode, the search engines a person uses come first, with the episode's own title.
  if (d.episode != null && !found) {
    const q2 = lookQ + (ei && ei.title ? ` "${ei.title}"` : '') + ' watch online';
    out.push(`<div class="look-first"><p>${icon('info')}<span>The free search sources this app can use didn't list a page for this exact episode. Google usually does: open it with the episode's own title.</span></p>
      <a class="btn primary" href="${esc('https://www.google.com/search?q=' + encodeURIComponent(q2))}" target="_blank" rel="noopener noreferrer">${icon('search')}Search Google for episode ${esc(d.episode)}${icon('external')}</a></div>`);
  }
  out.push(`<div class="look-on">${icon('search')}<span>Also look on</span>${look.map(([n, u]) => `<a class="chip-btn" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(n)}${icon('external')}</a>`).join('')}</div>`);
  if (d.watch.length) {
    out.push(`<div class="watch-grid">${d.watch.map((w, i) => {
      const img = safeHref(w.image) !== '#' ? `<img src="${esc(w.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
      const flags = [
        w.episodeFound === true ? `<span class="flag ok">${icon('check')}Episode ${esc(d.episode)}</span>` : w.episodeFound === false ? '<span class="flag">Episode not named</span>' : '',
        w.hasPlayer ? `<span class="flag ok">${icon('play')}Video player</span>` : '',
        w.kind === 'official' ? `<span class="flag off">${icon('shield')}Official</span>` : ''
      ].join('');
      return `<article class="wcard k-${esc(w.kind)}" style="--i:${Math.min(i, 12)}">
        <a class="wc-thumb" href="${esc(safeHref(w.url))}" target="_blank" rel="noopener noreferrer"><span class="v-ph">${icon(w.kind === 'info' ? 'bookOpen' : 'tv')}</span>${img}${w.hasPlayer || w.kind === 'official' || w.kind === 'video' ? `<span class="v-play">${icon('play')}</span>` : ''}</a>
        <div class="wc-body">
          <div class="w-site">${fav(w.url)}<span>${esc(w.site)}</span><span class="kind">${esc(KIND_TXT[w.kind] || '')}</span>${star(w.url, w.title, 'link')}</div>
          ${ext(w.url, highlight(w.title, ws), 'wc-title')}
          ${w.snippet ? `<p class="w-snip">${highlight(w.snippet, ws)}</p>` : ''}
          <div class="flags">${matchBadge(w.match)}${flags}</div>
        </div></article>`;
    }).join('')}</div>`);
  }
  if ((d.videos || []).length) {
    out.push(`<div class="block"><div class="block-head"><h4>Videos that name it · ${d.videos.length}</h4></div>${videoGrid(d.videos, ws)}</div>`);
  }
  out.push(`<p class="muted small fair-note">${icon('info')}Links come from the search engines. Official pages are marked; other sites may show ads or pop-ups.</p>`);
  out.push(actions([['json', 'JSON']], d));
  return out.join('');
}

// ---------- news ----------
function newsView(d) {
  const ws = words(d.topic);
  const out = [meta(d), notices(d)];
  if (d.news.length) {
    out.push(`<div class="news-list">${d.news.map((n, i) => {
      const t = Date.parse(n.date);
      const img = safeHref(n.image) !== '#' ? `<img class="n-img" src="${esc(n.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
      return `<article class="ncard" style="--i:${Math.min(i, 14)}">
        <div class="n-main">
          <div class="w-site"><span class="n-src">${esc(n.source)}</span>${trustBadge(n.trust)}${Number.isNaN(t) ? '' : `<span class="muted">· ${esc(timeAgo(t))}</span>`}</div>
          ${ext(n.url, highlight(n.title, ws), 'n-title l-title')}
          ${n.snippet ? `<p class="w-snip">${highlight(n.snippet, ws)}</p>` : ''}
          ${(n.more || []).length ? `<div class="n-more">${icon('layers')}<span>Also on</span>${n.more.slice(0, 5).map((m) => ext(m.url, esc(m.source), 'cite')).join('')}${n.more.length > 5 ? `<span class="muted">+${n.more.length - 5}</span>` : ''}</div>` : ''}
        </div>${img}</article>`;
    }).join('')}</div>`);
  }
  out.push(actions([['json', 'JSON']], d));
  return out.join('');
}

// ---------- pictures ----------
function imageDl(m) {
  const key = store.get('accessKey', '');
  return '/api/image?' + new URLSearchParams({ url: m.full, name: m.title || 'picture', ...(key ? { key } : {}) });
}
function imagesView(d) {
  const out = [meta(d), notices(d)];
  if (d.images.length) {
    out.push(`<div class="igrid">${d.images.map((m, i) => `<figure class="icard" style="--i:${Math.min(i, 20)}">
        <a class="i-thumb" href="${esc(safeHref(m.full))}" target="_blank" rel="noopener noreferrer"><img src="${esc(safeHref(m.thumb || m.full))}" alt="${esc(m.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.closest('figure').remove()"></a>
        <figcaption><span class="i-title" title="${esc(m.title)}">${esc(m.title || 'Picture')}</span>
          <span class="i-meta">${esc([m.source, m.width && m.height ? m.width + '×' + m.height : '', m.license].filter(Boolean).join(' · '))}</span>
          <span class="i-acts"><a class="icon-btn sm" href="${esc(imageDl(m))}" download title="Download" aria-label="Download">${icon('download')}</a>${m.page ? `<a class="icon-btn sm" href="${esc(safeHref(m.page))}" target="_blank" rel="noopener noreferrer" title="Open its page" aria-label="Open its page">${icon('external')}</a>` : ''}</span>
        </figcaption></figure>`).join('')}</div>`);
    out.push('<p class="muted small fair-note">' + icon('info') + 'Check each picture’s licence on its page before you use it in your own work.</p>');
  }
  out.push(actions([['json', 'JSON']], d));
  return out.join('');
}

// ---------- compare ----------
function compareView(d) {
  const out = [meta(d), notices(d)];
  out.push(`<div class="cmp-cards" style="--n:${d.cards.length}">${d.cards.map((c) => `<div class="cmp-card ${c.missing ? 'missing' : ''}">
      ${safeHref(c.image) !== '#' ? `<img src="${esc(c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="cmp-ph">${icon('user')}</span>`}
      <b>${esc(c.title)}</b>${c.description ? `<small>${esc(c.description)}</small>` : c.missing ? '<small>Not found</small>' : ''}
      ${c.url ? ext(c.url, 'Wikipedia', 'cite') : ''}</div>`).join('')}</div>`);
  if (d.rows.length) {
    out.push(`<div class="table-wrap cmp-wrap"><table class="tbl cmp"><thead><tr><th></th>${d.cards.map((c) => `<th>${esc(c.title)}</th>`).join('')}</tr></thead><tbody>
      ${d.rows.map((r) => `<tr><th>${esc(r.label)}</th>${r.values.map((v) => `<td>${v ? esc(v) : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
  }
  if (d.cards.some((c) => c.extract)) out.push(`<div class="cmp-text">${d.cards.filter((c) => c.extract).map((c) => `<p><b>${esc(c.title)}:</b> ${esc(c.extract)}</p>`).join('')}</div>`);
  if (d.web && d.web.length) out.push(webList(d.web, words(d.items.join(' ')), 'Comparisons on the web', true));
  out.push(actions([['json', 'JSON']], d));
  return out.join('');
}

function videoGrid(list, ws) {
  return `<div class="vgrid">${list.map((v, i) => {
    const thumb = safeHref(v.thumbnail) !== '#' ? `<img src="${esc(v.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
    const metaLine = [v.channel, fmtViews(v.views), fmtDate(v.date)].filter(Boolean).map(esc).join(' · ');
    const from = v.foundOn && hostOf(v.foundOn) !== hostOf(v.url) ? `<div class="v-from">on ${ext(v.foundOn, esc(hostOf(v.foundOn)))}</div>` : '';
    return `<article class="vcard" style="--i:${i}">
      <a class="v-thumb" href="${esc(safeHref(v.url))}" target="_blank" rel="noopener noreferrer"><span class="v-ph">${icon('video')}</span>${thumb}
        <span class="v-play">${icon('play')}</span>
        ${v.duration ? `<span class="v-dur">${fmtDur(v.duration)}</span>` : ''}</a>
      <div class="v-body">
        <div class="v-row"><span class="v-src ${SRC_CLASS[v.source] || ''}">${esc(v.source)}</span>${matchBadge(v.match)}${star(v.url, v.title || hostOf(v.url), 'video', `data-thumb="${esc(safeHref(v.thumbnail) !== '#' ? v.thumbnail : '')}"`)}</div>
        ${ext(v.url, highlight(v.title || hostOf(v.url), ws), 'v-title')}
        ${metaLine ? `<div class="v-meta">${metaLine}</div>` : ''}${from}
      </div></article>`;
  }).join('')}</div>`;
}

export function renderResult(el, d, hooks = {}) {
  if (!d) return;
  if (d.error) { el.innerHTML = `<div class="notice err">${icon('alert')}<span>${esc(d.error)}</span></div>`; return; }
  if (d.mode === 'note') {
    el.innerHTML = `<div class="notice">${icon('filter')}<span>${esc(d.note)}</span></div>${d.research ? `<div class="r-actions"><button class="chip-btn" data-research>${icon('search')}<span>Search the web for “${esc(d.research)}”</span></button></div>` : ''}`;
    const b = el.querySelector('[data-research]');
    if (b) b.onclick = () => hooks.onResearch && hooks.onResearch(d.research);
    return;
  }
  let filter = 'all';
  const draw = () => {
    const view = { videos, watch: watchView, news: newsView, images: imagesView, compare: compareView }[d.mode];
    el.innerHTML = d.mode === 'links' ? links(d, filter) : view ? view(d) : answers(d);
    el.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = () => download(d, b.dataset.dl)));
    el.querySelectorAll('[data-exp-open]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const m = b.nextElementSibling; const open = !m.classList.contains('open'); document.querySelectorAll('.exp-menu.open').forEach((x) => x.classList.remove('open')); m.classList.toggle('open', open); }));
    el.querySelectorAll('[data-exp]').forEach((b) => (b.onclick = () => { b.closest('.exp-menu').classList.remove('open'); exportResult(d, b.dataset.exp, hooks.question); }));
    el.querySelectorAll('[data-lf]').forEach((b) => (b.onclick = () => { filter = b.dataset.lf; draw(); }));
    el.querySelectorAll('[data-copy]').forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); b.innerHTML = icon('check'); setTimeout(() => (b.innerHTML = icon('copy')), 1200); } catch (_) { /* no clipboard */ } }));
    el.querySelectorAll('[data-rule]').forEach((b) => (b.onclick = () => hooks.onMakeRule && hooks.onMakeRule(b.dataset.rule)));
    el.querySelectorAll('[data-star]').forEach((b) => (b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const url = b.dataset.star;
      if (saved.has(url)) { saved.removeUrl(url); b.classList.remove('on'); toast('Removed from Saved'); return; }
      saved.add({ kind: b.dataset.kind, url, title: b.dataset.title, thumb: b.dataset.thumb || '', query: hooks.question || d.query || d.topic || '' });
      b.classList.add('on', 'pop'); setTimeout(() => b.classList.remove('pop'), 400);
      toast('Saved');
    }));
    // tap a link to preview it inside the app (Ctrl or ⌘ + click still opens the site)
    if (hooks.onPreview && settings.get('previewLinks')) {
      el.querySelectorAll('a.cite, a.src-title, a.l-title, .tbl a, a.wc-title').forEach((a) => (a.onclick = (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
        e.preventDefault();
        hooks.onPreview(a.href);
      }));
    }
    el.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
      const text = resultText(d, hooks.question);
      if (b.dataset.act === 'copy') {
        try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (_) { toast('Could not copy', 'err'); }
      } else if (b.dataset.act === 'share') {
        const link = location.origin + '/#/?q=' + encodeURIComponent(hooks.question || d.query || d.topic || '');
        if (navigator.share) { try { await navigator.share({ title: 'Web Scraper', text, url: link }); } catch (_) { /* closed */ } }
        else { try { await navigator.clipboard.writeText(text + '\n\n' + link); toast('Copied with a link to search it again'); } catch (_) { toast('Could not copy', 'err'); } }
      } else if (b.dataset.act === 'save') {
        const key = answerKey(d);
        if (savedAnswer(d)) { saved.save(saved.list().filter((x) => x.url !== key)); b.classList.remove('on'); b.querySelector('span').textContent = 'Save'; toast('Removed from Saved'); return; }
        const first = (d.summary || [])[0];
        saved.add({ kind: 'answer', url: key, query: hooks.question || d.query || d.topic || '', title: hooks.question || d.query || d.topic || 'Answer',
          text: d.mode === 'videos' ? d.videos.slice(0, 5).map((v) => v.title).join(' · ') : (d.summary || []).slice(0, 3).map((x) => x.text).join(' ') || (first && first.text) || '',
          sources: d.mode === 'videos' ? d.videos.slice(0, 4).map((v) => v.url) : [...new Set((d.summary || []).map((x) => x.url))] });
        b.classList.add('on'); b.querySelector('span').textContent = 'Saved'; toast('Saved');
      }
    }));
  };
  draw();
}

export function resultSummary(d) {
  if (!d || d.error) return d && d.error ? 'Error' : '';
  if (d.mode === 'videos') return d.videos.length + ' videos';
  if (d.mode === 'note') return '';
  if (d.mode === 'links') return d.links.length + ' links';
  if (d.mode === 'watch') return d.watch.length + ' places to watch' + ((d.videos || []).length ? ' · ' + d.videos.length + ' videos' : '');
  if (d.mode === 'news') return d.news.length + ' news stories';
  if (d.mode === 'images') return d.images.length + ' pictures';
  if (d.mode === 'compare') return 'Compared: ' + d.items.join(' vs ');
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


// ---------- export: Excel, CSV, PDF ----------
const iso = (t) => { const x = Date.parse(t); return Number.isNaN(x) ? '' : new Date(x).toISOString().slice(0, 10); };
/** Every table of a result: [{ name, rows: [[header...], [...]] }], the main one first. */
export function resultSheets(d) {
  const S = [];
  const add = (name, head, rows) => { if (rows.length) S.push({ name, header: true, rows: [head, ...rows] }); };
  if (d.mode === 'videos') add('Videos', ['Title', 'Source', 'Channel', 'Length', 'Date', 'Views', 'Match %', 'Link', 'Found on'], d.videos.map((v) => [v.title, v.source, v.channel, fmtDur(v.duration), iso(v.date), v.views || '', v.match ?? '', v.url, v.foundOn || '']));
  else if (d.mode === 'links') add('Links', ['Type', 'Text', 'Link', 'Found on', 'Match %'], d.links.map((l) => [l.type, l.text, l.url, l.foundOn || '', l.match ?? '']));
  else if (d.mode === 'watch') {
    add('Watch', ['Title', 'Site', 'Kind', 'Episode named', 'Video player', 'Match %', 'Link'], d.watch.map((w) => [w.title, w.site, KIND_TXT[w.kind] || w.kind, w.episodeFound == null ? '' : w.episodeFound ? 'Yes' : 'No', w.hasPlayer ? 'Yes' : '', w.match, w.url]));
    add('Videos', ['Title', 'Source', 'Length', 'Link'], (d.videos || []).map((v) => [v.title, v.source, fmtDur(v.duration), v.url]));
  } else if (d.mode === 'news') add('News', ['Title', 'Site', 'Date', 'Link', 'Also on'], d.news.map((n) => [n.title, n.source, iso(n.date), n.url, (n.more || []).map((m) => m.source).join(', ')]));
  else if (d.mode === 'images') add('Pictures', ['Title', 'Source', 'Width', 'Height', 'Licence', 'By', 'Picture link', 'Page'], d.images.map((m) => [m.title, m.source, m.width || '', m.height || '', m.license, m.by, m.full, m.page || '']));
  else if (d.mode === 'compare') add('Compare', ['', ...d.cards.map((c) => c.title)], d.rows.map((r) => [r.label, ...r.values]));
  else {
    add('Answer', ['#', 'Sentence', 'Site', 'Link', 'Also on'], (d.summary || []).map((x, i) => [i + 1, x.text, hostOf(x.url), x.url, (x.alsoOn || []).map(hostOf).join(', ')]));
    if (d.profile) add('About', ['Fact', 'Value'], [['Name', d.profile.title], ['Description', d.profile.description], ...(d.profile.facts || []).map((f) => [f.label, f.value]), ['Source', d.profile.url]]);
    add('Sources', ['Title', 'Site', 'Match %', 'Read', 'Note', 'Link'], (d.pages || []).map((p) => [p.title || '', hostOf(p.finalUrl || p.url), p.match ?? '', p.status, p.note || '', p.finalUrl || p.url]));
    const ok = (d.pages || []).filter((p) => p.status === 'ok' && (p.facts || p.rule));
    const cols = [...new Set(ok.flatMap((p) => [...Object.keys(p.facts || {}), ...Object.keys((p.rule && p.rule.fields) || {})]))].filter((c) => !/^(title|description|image)$/.test(c));
    if (cols.length) add('Details', ['Page', ...cols], ok.map((p) => [p.finalUrl || p.url, ...cols.map((c) => { const v = (p.rule && p.rule.fields && p.rule.fields[c]) ?? (p.facts || {})[c]; return Array.isArray(v) ? v.join(', ') : v ?? ''; })]));
    if ((d.items || []).length) { const ic = [...new Set(d.items.flatMap((it) => Object.keys(it).filter((k) => k !== '_source')))]; add('Items', [...ic, 'Source'], d.items.map((it) => [...ic.map((c) => (Array.isArray(it[c]) ? it[c].join(', ') : it[c] || '')), it._source])); }
    add('Web results', ['Title', 'Link', 'Snippet'], (d.web || []).map((w) => [w.title, w.url, w.snippet]));
  }
  return S;
}

export function exportResult(d, kind, question) {
  const title = question || d.query || d.topic || 'search';
  const base = 'search-' + String(title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40);
  const sheets = resultSheets(d);
  if (kind === 'json') return saveFile(base + '.json', JSON.stringify(d, null, 2), 'application/json');
  if (!sheets.length) { toast('Nothing to export yet', 'err'); return; }
  if (kind === 'csv') return saveFile(base + '.csv', rowsCsv(sheets[0].rows), 'text/csv');
  if (kind === 'xlsx') {
    const blob = makeXlsx(sheets);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = base + '.xlsx'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    return;
  }
  if (kind === 'pdf') return printSheets(title, sheets, d);
}

/** Lays the tables out on a clean page and opens the print window (Save as PDF). */
export function printSheets(title, sheets, d) {
  let box = document.getElementById('printArea');
  if (!box) { box = document.createElement('div'); box.id = 'printArea'; document.body.appendChild(box); }
  const isLink = (v) => /^https?:\/\//.test(String(v));
  box.innerHTML = `<h1>${esc(title)}</h1><p class="p-meta">Web Scraper · ${esc(new Date().toLocaleString())}${d && d.stats && d.stats.seconds ? '' : ''}</p>
    ${sheets.map((sh) => `<h2>${esc(sh.name)}</h2><table><thead><tr>${sh.rows[0].map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${sh.rows.slice(1).map((r) => `<tr>${r.map((v) => `<td>${isLink(v) ? `<a href="${esc(v)}">${esc(String(v).length > 60 ? String(v).slice(0, 57) + '…' : v)}</a>` : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('')}`;
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => { window.print(); setTimeout(done, 1500); }, 60);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('.exp-wrap')) document.querySelectorAll('.exp-menu.open').forEach((m) => m.classList.remove('open'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.exp-menu.open').forEach((m) => m.classList.remove('open'));
  });
}
