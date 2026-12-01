'use strict';

// ---------- small helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); }
};
const listOf = (s) => String(s || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return u; } };
const safeHref = (u) => (/^https?:\/\//i.test(u) ? u : '#');

function words(q) {
  return [...new Set(String(q || '').toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 2))];
}
function highlight(text, ws) {
  let h = esc(text);
  if (!ws.length) return h;
  // whole words only, so "time" does not light up inside "Times"
  const re = new RegExp('(?<![\\p{L}\\p{N}])(' + ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
  return h.replace(re, '<mark>$1</mark>');
}

async function api(path, body) {
  const headers = { 'Content-Type': 'application/json' };
  const key = store.get('accessKey', '');
  if (key) headers['X-Access-Key'] = key;
  const r = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
  let data;
  try { data = await r.json(); } catch (_) { throw new Error('The server did not answer properly (HTTP ' + r.status + ').'); }
  if (!r.ok && data && data.error) throw new Error(data.error);
  return data;
}

// ---------- theme, tabs, settings ----------
if (store.get('theme', 'dark') === 'light') document.documentElement.classList.add('light');
$('#themeBtn').onclick = () => {
  const light = document.documentElement.classList.toggle('light');
  store.set('theme', light ? 'light' : 'dark');
};
$$('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  $$('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === name));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
}
$('#settingsBtn').onclick = () => { $('#accessKey').value = store.get('accessKey', ''); $('#settings').showModal(); };
$('#settings').addEventListener('close', () => store.set('accessKey', $('#accessKey').value.trim()));

// ---------- search ----------
const EXAMPLES = [
  'Sajek Valley travel video',
  'how to draw a cat YouTube',
  'Samsung Galaxy S24 Ultra price in Bangladesh',
  'best time to visit Sajek Valley',
  'সুন্দরবন ভ্রমণ ভিডিও'
];
$('#examples').innerHTML = EXAMPLES.map((e) => `<button type="button">${esc(e)}</button>`).join('');
$$('#examples button').forEach((b) => (b.onclick = () => { $('#q').value = b.textContent; $('#q').focus(); }));

let lastResult = null;
let mode = store.get('mode', 'auto');

// --- mode buttons ---
function setMode(m) {
  mode = m;
  store.set('mode', m);
  $$('.mode').forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle('active', on); b.setAttribute('aria-checked', on); });
  const ph = { auto: 'e.g. Sajek Valley travel videos on YouTube', answers: 'e.g. Samsung Galaxy S24 Ultra price in Bangladesh', videos: 'e.g. how to make tea (add “YouTube” for YouTube only)', links: 'e.g. pdf links (paste the page in Advanced → Read these links)' };
  $('#q').placeholder = ph[m] || ph.auto;
}
$$('.mode').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
setMode(mode);

// --- Advanced panel (hidden until clicked; choices are remembered) ---
const ADV_IDS = ['count', 'maxPages', 'vlength', 'since', 'vlang', 'linkType', 'voiceLang'];
const ADV_DEFAULTS = { count: 'auto', maxPages: '6', vlength: 'any', since: 'any', vlang: 'any', linkType: 'auto', voiceLang: 'bn-BD', voiceAuto: true, sameSite: false, sources: ['youtube', 'dailymotion', 'commons', 'web'] };
function loadAdv() {
  const a = { ...ADV_DEFAULTS, ...store.get('advanced', {}) };
  ADV_IDS.forEach((id) => { if ([...$('#' + id).options].some((o) => (o.value || o.text) === a[id])) $('#' + id).value = a[id]; });
  $('#voiceAuto').checked = !!a.voiceAuto;
  $('#sameSite').checked = !!a.sameSite;
  $$('#sources input').forEach((c) => (c.checked = a.sources.includes(c.value)));
}
function saveAdv() {
  const a = {};
  ADV_IDS.forEach((id) => (a[id] = $('#' + id).value));
  a.voiceAuto = $('#voiceAuto').checked;
  a.sameSite = $('#sameSite').checked;
  a.sources = $$('#sources input').filter((c) => c.checked).map((c) => c.value);
  store.set('advanced', a);
}
loadAdv();
$('#advanced').addEventListener('change', saveAdv);
$('#advBtn').onclick = () => {
  const open = $('#advanced').hidden;
  $('#advanced').hidden = !open;
  $('#advBtn').setAttribute('aria-expanded', open);
};
$('#resetAdv').onclick = () => { store.set('advanced', {}); loadAdv(); $('#sites').value = ''; $('#must').value = ''; $('#exclude').value = ''; $('#urls').value = ''; };
function openAdvanced() { $('#advanced').hidden = false; $('#advBtn').setAttribute('aria-expanded', true); }

// --- translation: the browser's own translator first (Chrome), then a free service ---
const BN = /[ঀ-৿]/;
let trOn = store.get('translate', false);
$('#trDir').value = store.get('trDir', 'bn-en');
function setTr(on) {
  trOn = on;
  store.set('translate', on);
  $('#trBtn').setAttribute('aria-pressed', on);
}
setTr(trOn);
$('#trDir').onchange = () => store.set('trDir', $('#trDir').value);
$('#trBtn').onclick = async () => {
  setTr(!trOn);
  if (trOn && $('#q').value.trim()) await translateBox();
};
const translators = {};
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
// Chrome's built-in translator works on your device for free, but only once its
// language pack is downloaded. Until then the free online service is used, and
// the download is started in the background for next time.
async function browserTranslate(text, from, to) {
  if (!('Translator' in self)) return null;
  const key = from + to;
  try {
    if (!translators[key]) {
      const av = await withTimeout(self.Translator.availability({ sourceLanguage: from, targetLanguage: to }), 3000);
      if (av !== 'available') {
        if (av === 'downloadable' && !translators[key + ':dl']) {
          translators[key + ':dl'] = true;
          self.Translator.create({ sourceLanguage: from, targetLanguage: to }).then((t) => (translators[key] = t)).catch(() => {});
        }
        return null;
      }
      translators[key] = await withTimeout(self.Translator.create({ sourceLanguage: from, targetLanguage: to }), 5000);
    }
    return await withTimeout(translators[key].translate(text), 6000);
  } catch (_) { return null; }
}
async function translateText(text) {
  const [from, to] = $('#trDir').value.split('-');
  // nothing to do if the text is already in the target language
  if (from === 'bn' && !BN.test(text)) return null;
  if (from === 'en' && BN.test(text)) return null;
  const local = await browserTranslate(text, from, to);
  if (local) return { text: local, by: 'your browser' };
  const r = await api('/api/translate', { text, from, to });
  return r && r.text ? { text: r.text, by: 'MyMemory (free)' } : null;
}
async function translateBox() {
  const orig = $('#q').value.trim();
  if (!orig) return false;
  const note = $('#trNote');
  note.className = 'tr-note';
  note.innerHTML = '<span class="spinner" style="width:13px;height:13px;border-width:2px;display:inline-block;vertical-align:-2px"></span> Translating…';
  try {
    const r = await translateText(orig);
    if (!r) { note.className = 'tr-note hidden'; return false; }
    $('#q').value = r.text;
    note.innerHTML = `Translated by ${esc(r.by)} from: <b>${esc(orig)}</b> · <button type="button" class="link small" id="trUndo">Use the original</button>`;
    $('#trUndo').onclick = () => { $('#q').value = orig; note.className = 'tr-note hidden'; $('#q').dataset.keep = '1'; };
    return true;
  } catch (err) {
    note.innerHTML = 'Could not translate: ' + esc(err.message);
    return false;
  }
}

// --- voice ---
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
if (!SR) {
  $('#micBtn').title = 'Voice search works in Chrome or Edge';
  $('#voiceHint').textContent = 'This browser has no voice input. Use Chrome or Edge.';
}
$('#micBtn').onclick = () => {
  if (!SR) { setStatus('Voice search works in Chrome or Edge. This browser does not support it.', 'error'); return; }
  if (rec) { rec.stop(); return; }
  rec = new SR();
  rec.lang = $('#voiceLang').value;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  $('#micBtn').classList.add('listening');
  setStatus('🎙 Listening… speak now (' + ($('#voiceLang').value.startsWith('bn') ? 'বাংলা' : 'English') + ')', 'loading');
  rec.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const t = ev.results[i][0].transcript;
      if (ev.results[i].isFinal) finalText += t; else interim += t;
    }
    $('#q').value = (finalText + ' ' + interim).trim();
  };
  rec.onerror = (ev) => {
    const msg = ev.error === 'not-allowed' ? 'Microphone permission was blocked. Allow the microphone for this site and try again.' : ev.error === 'no-speech' ? 'I did not hear anything. Try again.' : 'Voice input stopped: ' + ev.error;
    setStatus(esc(msg), 'error');
  };
  rec.onend = async () => {
    $('#micBtn').classList.remove('listening');
    rec = null;
    if (!finalText.trim()) { if ($('#status').textContent.startsWith('🎙')) hideStatus(); return; }
    hideStatus();
    $('#q').value = finalText.trim();
    if (trOn) await translateBox();
    if ($('#voiceAuto').checked) $('#searchForm').requestSubmit();
  };
  rec.start();
};

// --- run a search ---
$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (trOn && !$('#q').dataset.keep) await translateBox();
  delete $('#q').dataset.keep;
  const linkType = $('#linkType').value;
  const body = {
    mode,
    query: $('#q').value.trim(),
    sites: listOf($('#sites').value),
    mustWords: listOf($('#must').value),
    excludeWords: listOf($('#exclude').value),
    maxPages: Number($('#maxPages').value),
    urls: listOf($('#urls').value),
    rules: store.get('rules', {}),
    count: $('#count').value,
    sources: $$('#sources input').filter((c) => c.checked).map((c) => c.value),
    length: $('#vlength').value,
    since: $('#since').value,
    lang: $('#vlang').value,
    linkType: linkType === 'auto' ? undefined : linkType,
    sameSite: $('#sameSite').checked
  };
  if (!body.query && !body.urls.length) { setStatus('Type what you want to find first.', 'error'); return; }
  $('#goBtn').disabled = true;
  $('#results').innerHTML = '';
  setStatus('<span class="spinner"></span> Searching… this can take up to a minute.', 'loading');
  try {
    const data = await api('/api/search', body);
    lastResult = data;
    hideStatus();
    if (data.mode === 'videos') renderVideos(data);
    else if (data.mode === 'links') renderLinks(data);
    else renderResults(data);
    saveRecent(body);
    $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    setStatus(esc(err.message), 'error');
  } finally {
    $('#goBtn').disabled = false;
  }
});

function setStatus(html, kind) {
  const s = $('#status');
  s.className = 'status' + (kind === 'error' ? ' error' : '');
  s.innerHTML = html;
}
function hideStatus() { $('#status').className = 'status hidden'; }

function searchPills(searches) {
  return (searches || []).map((s) => `<span class="pill" title="${esc((s.tried || []).map((t) => t.engine + ': ' + t.note).join(' · '))}">${esc(s.engine || 'no engine')}: “${esc(s.text)}”</span>`).join('');
}

// --- videos ---
function fmtDur(s) {
  if (!s && s !== 0) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
}
function fmtDate(d) {
  const t = Date.parse(d);
  if (Number.isNaN(t)) return '';
  return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
function fmtViews(n) {
  if (!n) return '';
  return (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : n) + ' views';
}
const SRC_CLASS = { YouTube: 'yt', Dailymotion: 'dm', Vimeo: 'vimeo', 'Wikimedia Commons': 'commons' };

function renderVideos(d) {
  const out = [];
  out.push(`<div class="stats">
    <span class="pill good">${d.videos.length} video(s)</span>
    <span class="pill">${d.stats.sourcesUsed} source(s)</span>
    <span class="pill">${d.stats.seconds}s</span>
    ${d.youtubeOnly ? '<span class="pill warn">YouTube only</span>' : ''}
    ${d.sources.map((s) => `<span class="pill ${s.found ? '' : 'off'}" title="${esc(s.note)}">${esc(s.name)}: ${s.found}</span>`).join('')}
    ${searchPills(d.searches)}
  </div>`);
  for (const w of d.warnings || []) out.push(`<div class="status">ℹ️ ${esc(w)}</div>`);
  if (d.videos.length) {
    const ws = words(d.topic);
    out.push(`<div class="card"><div class="row-head"><h2>Videos about “${esc(d.topic)}”</h2>
      <div class="btn-row"><button class="link" data-dl="videos-csv">Download CSV</button><button class="link" data-dl="json">JSON</button></div></div>
      <div class="video-grid" style="margin-top:14px">
      ${d.videos.map((v) => {
        const href = esc(safeHref(v.url));
        const thumb = safeHref(v.thumbnail) !== '#' ? `<img src="${esc(v.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
        const meta = [v.channel, fmtViews(v.views), fmtDate(v.date)].filter(Boolean).map(esc).join(' · ');
        const from = v.foundOn && hostOf(v.foundOn) !== hostOf(v.url) ? `<a class="vfrom" href="${esc(safeHref(v.foundOn))}" target="_blank" rel="noopener">Found on ${esc(hostOf(v.foundOn))}</a>` : '';
        return `<div class="vcard">
          <a class="thumb" href="${href}" target="_blank" rel="noopener"><span class="noimg">▶</span>${thumb}
            <span class="play"><span></span></span>
            <span class="badge src ${SRC_CLASS[v.source] || ''}">${esc(v.source)}</span>
            ${v.duration ? `<span class="badge dur">${fmtDur(v.duration)}</span>` : ''}
          </a>
          <div class="vbody">
            <a class="vtitle" href="${href}" target="_blank" rel="noopener">${highlight(v.title || hostOf(v.url), ws)}</a>
            ${meta ? `<div class="vmeta">${meta}</div>` : ''}
            ${from}
          </div>
        </div>`;
      }).join('')}
      </div></div>`);
  }
  $('#results').innerHTML = out.join('');
  $$('[data-dl]').forEach((b) => (b.onclick = () => download(b.dataset.dl)));
}

// --- links ---
let linkFilter = 'all';
function renderLinks(d) {
  linkFilter = 'all';
  const draw = () => {
    const list = d.links.filter((l) => linkFilter === 'all' || l.type === linkFilter);
    const types = [...new Set(d.links.map((l) => l.type))];
    const out = [];
    out.push(`<div class="stats">
      <span class="pill good">${d.links.length} link(s)${d.total > d.links.length ? ' of ' + d.total : ''}</span>
      <span class="pill">${d.stats.pages} page(s) read</span>
      <span class="pill">${d.stats.seconds}s</span>
      ${d.linkType && d.linkType !== 'all' ? `<span class="pill warn">Only ${esc(d.linkType)}</span>` : ''}
      ${searchPills(d.searches)}
    </div>`);
    for (const w of d.warnings || []) out.push(`<div class="status">ℹ️ ${esc(w)}</div>`);
    const bad = d.pages.filter((p) => !['ok', 'file'].includes(p.status));
    if (d.links.length) {
      out.push(`<div class="card"><div class="row-head"><h2>Links</h2>
        <div class="btn-row"><button class="link" data-dl="links-csv">Download CSV</button><button class="link" data-dl="json">JSON</button></div></div>
        ${types.length > 1 ? `<div class="type-filter" style="margin-top:12px"><button class="${linkFilter === 'all' ? 'on' : ''}" data-t="all">All</button>${types.map((t) => `<button class="${linkFilter === t ? 'on' : ''}" data-t="${esc(t)}">${esc(t)} (${d.links.filter((l) => l.type === t).length})</button>`).join('')}</div>` : ''}
        <div class="table-wrap"><table class="data"><thead><tr><th>Type</th><th>Link</th><th>Found on</th></tr></thead><tbody>
        ${list.map((l) => `<tr><td><span class="tbadge ${esc(l.type)}">${esc(l.type)}</span></td>
          <td><a href="${esc(safeHref(l.url))}" target="_blank" rel="noopener">${highlight(l.text || hostOf(l.url), words((d.words || []).join(' ')))}</a><div class="lurl">${esc(l.url)}</div></td>
          <td>${l.foundOn === 'search' ? '<span class="muted small">search</span>' : `<a class="small" href="${esc(safeHref(l.foundOn))}" target="_blank" rel="noopener">${esc(hostOf(l.foundOn))}</a>`}</td></tr>`).join('')}
        </tbody></table></div></div>`);
    }
    if (bad.length) out.push(`<div class="card"><h3>Pages not read</h3>${bad.map((p) => `<div class="small"><a href="${esc(safeHref(p.url))}" target="_blank" rel="noopener">${esc(hostOf(p.url))}</a> <span class="note">${esc(p.note)}</span></div>`).join('')}</div>`);
    $('#results').innerHTML = out.join('');
    $$('[data-dl]').forEach((b) => (b.onclick = () => download(b.dataset.dl)));
    $$('.type-filter button').forEach((b) => (b.onclick = () => { linkFilter = b.dataset.t; draw(); }));
  };
  draw();
}

const FACT_LABELS = {
  productName: 'Product', price: 'Price', pricesInText: 'Prices seen', availability: 'Stock', brand: 'Brand', rating: 'Rating',
  published: 'Date', eventDate: 'Event date', author: 'Author', company: 'Company', salary: 'Salary', location: 'Location',
  cookTime: 'Total time', site: 'Site', pageType: 'Type'
};

function renderResults(d) {
  const ws = words(d.query).concat(d.mustWords.map((w) => w.toLowerCase()));
  const out = [];

  out.push(`<div class="stats">
    <span class="pill good">${d.stats.read} page(s) read</span>
    ${d.stats.skipped ? `<span class="pill warn">${d.stats.skipped} skipped</span>` : ''}
    <span class="pill">${d.stats.seconds}s</span>
    ${d.searches.map((s) => `<span class="pill" title="${esc((s.tried || []).map((t) => t.engine + ': ' + t.note).join(' · '))}">${esc(s.engine || 'no engine')}: “${esc(s.text)}”</span>`).join('')}
  </div>`);

  for (const w of d.warnings || []) out.push(`<div class="status">ℹ️ ${esc(w)}</div>`);

  if (d.summary && d.summary.length) {
    out.push(`<div class="card"><div class="row-head"><h2>Quick answer</h2><span class="muted small">Real sentences from the pages</span></div>
      <ol class="summary">${d.summary.map((s) => `<li>${highlight(s.text, ws)}<a class="src" href="${esc(safeHref(s.url))}" target="_blank" rel="noopener">${esc(hostOf(s.url))}</a></li>`).join('')}</ol></div>`);
  }

  // Facts / rule fields table
  const ok = d.pages.filter((p) => p.status === 'ok');
  const ruleCols = new Set();
  ok.forEach((p) => p.rule && Object.keys(p.rule.fields || {}).forEach((k) => ruleCols.add(k)));
  const factCols = ['productName', 'price', 'rating', 'published', 'author', 'company', 'salary', 'location'].filter((k) => ok.some((p) => p.facts && p.facts[k]));
  if (ruleCols.size || factCols.length) {
    const cols = [...ruleCols, ...factCols];
    out.push(`<div class="card"><div class="row-head"><h2>Found details</h2>
      <div class="btn-row"><button class="link" data-dl="details-csv">Download CSV</button></div></div>
      <div class="table-wrap"><table class="data"><thead><tr><th>Page</th>${cols.map((c) => {
        const label = ruleCols.has(c) ? c : FACT_LABELS[c] || c;
        const clash = !ruleCols.has(c) && [...ruleCols].some((r) => r.toLowerCase() === label.toLowerCase());
        return `<th>${esc(label + (clash ? ' (auto)' : ''))}</th>`;
      }).join('')}</tr></thead><tbody>
      ${ok.map((p) => `<tr><td><a href="${esc(safeHref(p.finalUrl || p.url))}" target="_blank" rel="noopener">${esc(hostOf(p.finalUrl || p.url))}</a></td>${cols.map((c) => {
        const v = ruleCols.has(c) ? p.rule && p.rule.fields && p.rule.fields[c] : p.facts && p.facts[c];
        return `<td>${esc(Array.isArray(v) ? v.join(', ') : v || '')}</td>`;
      }).join('')}</tr>`).join('')}
      </tbody></table></div></div>`);
  }

  // Items from list rules
  if (d.items && d.items.length) {
    const cols = [...new Set(d.items.flatMap((it) => Object.keys(it).filter((k) => k !== '_source')))];
    out.push(`<div class="card"><div class="row-head"><h2>Items from your rules (${d.items.length})</h2>
      <div class="btn-row"><button class="link" data-dl="items-csv">Download CSV</button></div></div>
      <div class="table-wrap"><table class="data"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}<th>Source</th></tr></thead><tbody>
      ${d.items.slice(0, 200).map((it) => `<tr>${cols.map((c) => `<td>${/^https?:/.test(it[c] || '') ? `<a href="${esc(it[c])}" target="_blank" rel="noopener">link</a>` : esc(Array.isArray(it[c]) ? it[c].join(', ') : it[c] || '')}</td>`).join('')}<td><a href="${esc(safeHref(it._source))}" target="_blank" rel="noopener">${esc(hostOf(it._source))}</a></td></tr>`).join('')}
      </tbody></table></div></div>`);
  }

  // Sources
  out.push(`<div class="card"><div class="row-head"><h2>Sources</h2>
    <div class="btn-row"><button class="link" data-dl="json">Download all (JSON)</button><button class="link" data-dl="passages-csv">Matches (CSV)</button></div></div>`);
  for (const p of d.pages) {
    const url = p.finalUrl || p.url;
    const facts = Object.entries(p.facts || {}).filter(([k]) => FACT_LABELS[k] && k !== 'site');
    out.push(`<div class="page ${p.status === 'ok' ? '' : 'bad'}">
      <div class="page-title">${esc(p.title || hostOf(url))}</div>
      <a class="page-url" href="${esc(safeHref(url))}" target="_blank" rel="noopener">${esc(url)}</a>
      ${p.note ? `<div class="note">${esc(p.note)}</div>` : ''}
      ${facts.length ? `<div class="facts">${facts.map(([k, v]) => `<span class="fact"><b>${esc(FACT_LABELS[k])}</b>${esc(v)}</span>`).join('')}</div>` : ''}
      ${p.rule && p.rule.errors && p.rule.errors.length ? `<div class="note">Rule problem: ${esc(p.rule.errors.join('; '))}</div>` : ''}
      ${(p.passages || []).slice(0, 3).map((x) => `<div class="passage">${x.section ? `<span class="section">${esc(x.section)}</span>` : ''}${highlight(x.text, ws)}</div>`).join('')}
      ${p.status === 'ok' && !(p.passages || []).length ? '<div class="muted small">Read, but nothing on this page matched your words.</div>' : ''}
      ${p.status === 'ok' ? `<button class="link small" data-teach="${esc(url)}">Make a rule for ${esc(hostOf(url))}</button>` : ''}
    </div>`);
  }
  out.push('</div>');

  $('#results').innerHTML = out.join('');
  $$('[data-dl]').forEach((b) => (b.onclick = () => download(b.dataset.dl)));
  $$('[data-teach]').forEach((b) => (b.onclick = () => { showTab('rules'); $('#inspectUrl').value = b.dataset.teach; inspect(); }));
}

// ---------- downloads ----------
function csv(rows) {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v) => '"' + String(Array.isArray(v) ? v.join(', ') : v == null ? '' : v).replace(/"/g, '""') + '"';
  return '﻿' + [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}
function saveFile(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function download(kind) {
  const d = lastResult;
  if (!d) return;
  const base = 'scrape-' + (d.query || 'links').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40);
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

// ---------- recent searches ----------
function saveRecent(body) {
  if (!body.query) return;
  const r = store.get('recent', []).filter((x) => x.query !== body.query);
  r.unshift({ query: body.query, mode: body.mode, sites: body.sites, mustWords: body.mustWords, excludeWords: body.excludeWords });
  store.set('recent', r.slice(0, 12));
  renderRecent();
}
function renderRecent() {
  const r = store.get('recent', []);
  $('#recentWrap').classList.toggle('hidden', !r.length);
  $('#recent').innerHTML = r.map((x, i) => `<button class="chip" data-i="${i}">${esc(x.query)}${x.mode && x.mode !== 'auto' ? ` <span>· ${esc(x.mode)}</span>` : ''}${x.sites && x.sites.length ? ` <span>· ${esc(x.sites.join(', '))}</span>` : ''}</button>`).join('');
  $$('#recent .chip').forEach((b) => (b.onclick = () => {
    const x = r[b.dataset.i];
    $('#q').value = x.query; $('#sites').value = (x.sites || []).join(', ');
    $('#must').value = (x.mustWords || []).join(', '); $('#exclude').value = (x.excludeWords || []).join(', ');
    if (x.mode) setMode(x.mode);
    if ((x.sites || []).length || (x.mustWords || []).length || (x.excludeWords || []).length) openAdvanced();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }));
}
$('#clearRecent').onclick = () => { store.set('recent', []); renderRecent(); };
renderRecent();

// ---------- site rules ----------
function fieldRow(f = { name: '', selector: '', attr: '', all: false }) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td><input class="f-name" placeholder="price" value="${esc(f.name)}"></td>
    <td><input class="f-sel" placeholder=".price" value="${esc(f.selector)}"></td>
    <td><select class="f-attr">
      <option value="">Text</option><option value="href">Link (href)</option><option value="src">Image (src)</option><option value="content">content</option><option value="datetime">datetime</option><option value="title">title</option>
    </select></td>
    <td class="c"><input type="checkbox" class="f-all" ${f.all ? 'checked' : ''} title="Take every match, not just the first"></td>
    <td class="c"><button class="link" title="Remove">✕</button></td>`;
  const sel = tr.querySelector('.f-attr');
  if (f.attr && ![...sel.options].some((o) => o.value === f.attr)) sel.add(new Option(f.attr, f.attr));
  sel.value = f.attr || '';
  tr.querySelector('button').onclick = () => tr.remove();
  $('#ruleFields').appendChild(tr);
  return tr;
}
function readEditor() {
  return {
    domain: $('#ruleDomain').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''),
    rule: {
      listSelector: $('#ruleList').value.trim() || undefined,
      fields: $$('#ruleFields tr').map((tr) => ({
        name: tr.querySelector('.f-name').value.trim(),
        selector: tr.querySelector('.f-sel').value.trim(),
        attr: tr.querySelector('.f-attr').value || undefined,
        all: tr.querySelector('.f-all').checked || undefined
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
loadEditor('', null);

$('#addField').onclick = () => fieldRow();
$('#inspectBtn').onclick = () => inspect();

function guessName(s) {
  const map = { heading: 'title', price: 'price', amount: 'price', cost: 'price', title: 'title', name: 'name', headline: 'title', date: 'date', time: 'date', author: 'author', byline: 'author', rating: 'rating', stars: 'rating', review: 'reviews', brand: 'brand', model: 'model', location: 'location', address: 'address', salary: 'salary', company: 'company', stock: 'stock', availability: 'stock' };
  return map[s.why] || s.why || 'field';
}

async function inspect(withTest) {
  const url = $('#inspectUrl').value.trim();
  if (!url) return;
  const st = $('#inspectStatus');
  st.className = 'status';
  st.innerHTML = '<span class="spinner"></span> Opening the page…';
  try {
    const body = { url };
    if (withTest) body.rule = readEditor().rule;
    const d = await api('/api/inspect', body);
    if (d.error) { st.className = 'status error'; st.textContent = d.error; return; }
    st.className = 'status hidden';
    if (!$('#ruleDomain').value) $('#ruleDomain').value = hostOf(d.url);
    if (withTest) return renderTest(d.test);
    $('#suggestions').classList.remove('hidden');
    $('#suggestFields').innerHTML = d.fields.length
      ? d.fields.map((s, i) => `<button class="chip" data-i="${i}"><code>${esc(s.selector)}</code>${esc(s.sample)}${s.count > 1 ? ` <span>(×${s.count})</span>` : ''}</button>`).join('')
      : '<span class="muted small">No obvious parts found. You can still type a CSS selector yourself.</span>';
    $$('#suggestFields .chip').forEach((b) => (b.onclick = () => {
      const s = d.fields[b.dataset.i];
      const empty = $$('#ruleFields tr').find((tr) => !tr.querySelector('.f-sel').value);
      const tr = empty || fieldRow();
      tr.querySelector('.f-name').value = tr.querySelector('.f-name').value || guessName(s);
      tr.querySelector('.f-sel').value = s.selector;
      b.style.borderColor = 'var(--accent2)';
    }));
    $('#suggestListsWrap').classList.toggle('hidden', !d.lists.length);
    $('#suggestLists').innerHTML = d.lists.map((s, i) => `<button class="chip" data-i="${i}"><code>${esc(s.selector)} ×${s.count}</code>${esc(s.sample)}</button>`).join('');
    $$('#suggestLists .chip').forEach((b) => (b.onclick = () => { $('#ruleList').value = d.lists[b.dataset.i].selector; b.style.borderColor = 'var(--accent2)'; }));
  } catch (err) {
    st.className = 'status error';
    st.textContent = err.message;
  }
}

$('#testRule').onclick = () => {
  if (!$('#inspectUrl').value.trim()) { alert('Paste a page from the site in step 1 first.'); return; }
  inspect(true);
};

function renderTest(t) {
  if (!t) return;
  let html = '';
  if (t.errors && t.errors.length) html += `<div class="status error">${esc(t.errors.join('; '))}</div>`;
  if (t.items && t.items.length) {
    const cols = [...new Set(t.items.flatMap((x) => Object.keys(x)))];
    html += `<p class="muted small">${t.items.length} item(s) found. First 10:</p><div class="table-wrap"><table class="data"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${t.items.slice(0, 10).map((it) => `<tr>${cols.map((c) => `<td>${esc(Array.isArray(it[c]) ? it[c].join(', ') : it[c] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  } else if (Object.keys(t.fields || {}).length) {
    html += `<table class="data"><tbody>${Object.entries(t.fields).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(Array.isArray(v) ? v.join(', ') : v) || '<span class="muted">nothing found</span>'}</td></tr>`).join('')}</tbody></table>`;
  } else {
    html += '<p class="muted">Nothing found. Check the selectors.</p>';
  }
  $('#testOut').innerHTML = html;
}

$('#saveRule').onclick = () => {
  const { domain, rule } = readEditor();
  if (!domain) { alert('Type the website, e.g. example.com'); return; }
  if (!rule.fields.length) { alert('Add at least one field with a name and a selector.'); return; }
  const rules = store.get('rules', {});
  rules[domain] = rule;
  store.set('rules', rules);
  renderSaved();
  $('#testOut').innerHTML = `<div class="status">Saved. Results from ${esc(domain)} will now show these fields.</div>`;
};

function renderSaved() {
  const rules = store.get('rules', {});
  const keys = Object.keys(rules);
  $('#savedRules').innerHTML = keys.length
    ? keys.map((k) => `<div class="saved-rule"><div><b>${esc(k)}</b><div class="muted small">${rules[k].listSelector ? 'List of items · ' : ''}${esc((rules[k].fields || []).map((f) => f.name).join(', '))}</div></div>
      <div class="btn-row"><button class="link" data-edit="${esc(k)}">Edit</button><button class="link" data-del="${esc(k)}">Delete</button></div></div>`).join('')
    : '<p class="muted">No rules yet.</p>';
  $$('[data-edit]').forEach((b) => (b.onclick = () => { loadEditor(b.dataset.edit, rules[b.dataset.edit]); window.scrollTo({ top: 0, behavior: 'smooth' }); }));
  $$('[data-del]').forEach((b) => (b.onclick = () => {
    if (!confirm('Delete the rule for ' + b.dataset.del + '?')) return;
    delete rules[b.dataset.del];
    store.set('rules', rules);
    renderSaved();
  }));
}
renderSaved();

$('#exportRules').onclick = () => saveFile('web-scraper-rules.json', JSON.stringify(store.get('rules', {}), null, 2), 'application/json');
$('#importRules').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bad');
    store.set('rules', { ...store.get('rules', {}), ...data });
    renderSaved();
  } catch (_) {
    alert('That file is not a rules file.');
  }
  e.target.value = '';
};
