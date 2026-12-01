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
  'Samsung Galaxy S24 Ultra price in Bangladesh',
  'best time to visit Sajek Valley',
  'Adobe Stock contributor vector requirements',
  'how to start a YouTube channel steps'
];
$('#examples').innerHTML = EXAMPLES.map((e) => `<button type="button">${esc(e)}</button>`).join('');
$$('#examples button').forEach((b) => (b.onclick = () => { $('#q').value = b.textContent; $('#q').focus(); }));

let lastResult = null;

$('#searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    query: $('#q').value.trim(),
    sites: listOf($('#sites').value),
    mustWords: listOf($('#must').value),
    excludeWords: listOf($('#exclude').value),
    maxPages: Number($('#maxPages').value),
    urls: listOf($('#urls').value),
    rules: store.get('rules', {})
  };
  if (!body.query && !body.urls.length) { setStatus('Type what you want to find first.', 'error'); return; }
  $('#goBtn').disabled = true;
  $('#results').innerHTML = '';
  setStatus('<span class="spinner"></span> Searching and reading pages… this can take up to a minute.', 'loading');
  try {
    const data = await api('/api/search', body);
    lastResult = data;
    hideStatus();
    renderResults(data);
    saveRecent(body);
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

  for (const w of d.warnings || []) out.push(`<div class="status error">${esc(w)}</div>`);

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
  r.unshift({ query: body.query, sites: body.sites, mustWords: body.mustWords, excludeWords: body.excludeWords });
  store.set('recent', r.slice(0, 12));
  renderRecent();
}
function renderRecent() {
  const r = store.get('recent', []);
  $('#recentWrap').classList.toggle('hidden', !r.length);
  $('#recent').innerHTML = r.map((x, i) => `<button class="chip" data-i="${i}">${esc(x.query)}${x.sites && x.sites.length ? ` <span>· ${esc(x.sites.join(', '))}</span>` : ''}</button>`).join('');
  $$('#recent .chip').forEach((b) => (b.onclick = () => {
    const x = r[b.dataset.i];
    $('#q').value = x.query; $('#sites').value = (x.sites || []).join(', ');
    $('#must').value = (x.mustWords || []).join(', '); $('#exclude').value = (x.excludeWords || []).join(', ');
    if ((x.sites || []).length || (x.mustWords || []).length || (x.excludeWords || []).length) $('#moreOpts').open = true;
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
