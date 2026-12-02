'use strict';

// A short card about a person, team, phone or place, read from Wikipedia
// (its free public API, no key): picture, one-line description, a few lines
// and the facts box (born, club, height ...). Also "A vs B" side by side.

const cheerio = require('cheerio');
const { fetchText } = require('./http');
const { webSearch } = require('./search');
const { terms } = require('./rank');
const { prepare, wordCoverage, guessNames, bnToLatin } = require('./names');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const WIKI_HEADERS = { 'Api-User-Agent': BOT_UA };
const isBangla = (s) => /[ঀ-৿]/.test(s);

// Words that ask something about the thing rather than name it.
const ASKING = new Set(['price', 'prices', 'goals', 'goal', 'stats', 'news', 'latest', 'today', 'age', 'height', 'wife', 'salary', 'net', 'worth', 'career', 'record', 'records', 'video', 'videos', 'season', 'battery', 'capacity', 'camera', 'specs', 'spec', 'review', 'bangladesh', 'in', 'of', 'the', 'and', 'how', 'many', 'much', 'what', 'who', 'is', 'when', 'where', 'best', 'this', 'year', 'vs', 'versus', 'দাম', 'গোল', 'বয়স', 'খবর', 'কত', 'কে', 'কি']);

async function wikiJson(lang, params, fetchOpts, timeoutMs = 7000) {
  const url = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  const r = await fetchText(url, { ...fetchOpts, userAgent: BOT_UA, headers: WIKI_HEADERS, timeoutMs });
  if (!r.ok || !r.body) return null;
  try { return JSON.parse(r.body); } catch (_) { return null; }
}

const cleanCell = (s) => String(s || '').replace(/\[\d+\]|\[[a-z]\]|\[note \d+\]|\[citation needed\]/gi, '').replace(/\s*\n\s*/g, ', ').replace(/\s+/g, ' ').replace(/\s+([,.;)])/g, '$1').replace(/,\s*,/g, ',').trim();

/** Rows of the facts box on a Wikipedia page (label → value). */
function parseInfobox(html) {
  const $ = cheerio.load(html);
  const box = $('table.infobox').first();
  if (!box.length) return { rows: [], image: '' };
  box.find('style, sup.reference, .reference, .noprint, .mw-editsection').remove();
  box.find('br').replaceWith('\n');
  box.find('li').each((_, el) => { $(el).append('\n'); });
  const rows = [];
  box.find('tr').each((_, tr) => {
    const $tr = $(tr);
    const th = $tr.children('th');
    const td = $tr.children('td');
    if (th.length !== 1 || td.length !== 1) return;
    const label = cleanCell(th.text());
    let value = cleanCell(td.text())
      .replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/, '')       // "(1987-06-24) 24 June 1987"
      .replace(/\(\s*\d{4}-\d{2}-\d{2}\s*\)\s*/g, '')
      .replace(/^[\s,;·•|]+|[\s,;·•|]+$/g, '')
      .replace(/\s*,\s*,\s*/g, ', ');
    if (!label || !value || label.length > 40 || value.length > 220) return;
    if (/^(website|signature|footnotes|notes)$/i.test(label)) return;
    if (/^\d{4}\s*[–-]/.test(label) || /^\d{4}$/.test(label)) return; // career years: a list, not a fact
    if (!rows.some((r) => r.label === label)) rows.push({ label, value });
  });
  const src = box.find('img').first().attr('src') || '';
  return { rows: rows.slice(0, 16), image: src ? (src.startsWith('//') ? 'https:' + src : src) : '' };
}

/** Find the Wikipedia page for a name and read its card. Returns null when nothing fits. */
async function wikiCard(name, fetchOpts = {}, { strict = true } = {}) {
  const lang = isBangla(name) ? 'bn' : 'en';
  const s = await wikiJson(lang, { action: 'query', list: 'search', srsearch: name, srlimit: '3', srprop: '' }, fetchOpts);
  const hits = (s && s.query && s.query.search) || [];
  if (!hits.length) return null;
  const nameTerms = [...new Set(terms(name))].filter((t) => !ASKING.has(t));
  let title = null;
  for (const h of hits) {
    const tt = [...new Set(terms(h.title.replace(/\s*\(.*?\)\s*/g, ' ')))];
    // the page title must be (nearly) what you typed, so "Messi goals" doesn't open "List of goals"
    const covTitle = wordCoverage(prepare(name + ' ' + bnToLatin(name)), tt);
    const covName = wordCoverage(prepare(h.title), nameTerms);
    if (!strict || (covTitle >= 0.66 && covName >= 0.5)) { title = h.title; break; }
  }
  if (!title) return null;
  const [sum, parsed] = await Promise.all([
    wikiJson(lang, { action: 'query', prop: 'extracts|pageimages|description|info', exintro: '1', explaintext: '1', exsentences: '3', piprop: 'thumbnail', pithumbsize: '400', inprop: 'url', redirects: '1', titles: title }, fetchOpts),
    wikiJson(lang, { action: 'parse', page: title, prop: 'text', section: '0', redirects: '1', disablelimitreport: '1' }, fetchOpts, 8000)
  ]);
  const page = sum && sum.query && sum.query.pages && sum.query.pages[0];
  if (!page || page.missing) return null;
  if (/may refer to|can refer to/i.test(page.extract || '')) return null; // a list of meanings, not one thing
  const box = parsed && parsed.parse ? parseInfobox(parsed.parse.text) : { rows: [], image: '' };
  return {
    title: page.title,
    description: page.description || '',
    extract: String(page.extract || '').replace(/\s+/g, ' ').trim().slice(0, 600),
    image: (page.thumbnail && page.thumbnail.source) || box.image || '',
    facts: box.rows,
    url: page.fullurl || `https://${lang}.wikipedia.org/wiki/` + encodeURIComponent(page.title.replace(/ /g, '_')),
    source: 'Wikipedia'
  };
}

/** The thing a question is about: a pinned name, a capitalised name, or the question minus asking words. */
function subjectOf(query, names = []) {
  if (names.length) return names[0];
  const q = String(query || '').trim();
  const guessed = guessNames(q);
  if (guessed.length && guessed[0].split(/\s+/).length >= 1) {
    const g = guessed[0];
    const left = terms(g).filter((t) => !ASKING.has(t));
    if (left.length) return g;
  }
  const rest = q.split(/\s+/).filter((w) => !ASKING.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))).join(' ');
  return rest.split(/\s+/).length <= 5 ? rest : '';
}

/** Card for an answers search, or null. Quick: gives up after a few seconds. */
async function profileFor(query, names, fetchOpts = {}, ms = 9000) {
  const subject = subjectOf(query, names);
  if (!subject || subject.length < 3) return null;
  return Promise.race([
    wikiCard(subject, fetchOpts).catch(() => null),
    new Promise((res) => setTimeout(() => res(null), ms))
  ]);
}

// ---------- compare ----------

const VS_RE = /\s+(?:vs\.?|v\/s|versus|বনাম|ভার্সেস|ভিএস)\s+/i;
const COMPARE_RE = /^(?:compare|তুলনা(?:\s+কর[োুে]?)?)\s+(.+?)\s+(?:and|with|&|আর|ও|এবং)\s+(.+)$/i;
const COMPARE_TAIL_RE = /^(.+?)\s+(?:আর|ও|এবং|and)\s+(.+?)\s+(?:এর|এরমধ্যে|মধ্যে)?\s*তুলনা.*$/i;

/** "Messi vs Ronaldo" → ['Messi', 'Ronaldo'], or null. */
function detectCompare(query) {
  const q = String(query || '').trim().replace(/[?।]+$/, '');
  let parts = null;
  if (VS_RE.test(q)) parts = q.split(VS_RE);
  else { const m = q.match(COMPARE_RE) || q.match(COMPARE_TAIL_RE); if (m) parts = [m[1], m[2]]; }
  if (!parts) return null;
  parts = parts.map((p) => p.replace(/^(compare|তুলনা)\s+/i, '').replace(/\s+(comparison|তুলনা.*)$/i, '').trim()).filter(Boolean).slice(0, 3);
  return parts.length >= 2 ? parts : null;
}

// Facts that mean the same thing under different labels are put on one row.
const SAME_LABEL = { 'date of birth': 'Born', birth: 'Born', 'height': 'Height', 'position(s)': 'Position', 'position': 'Position', 'current team': 'Current team', 'team': 'Current team', 'club': 'Current team', 'number': 'Number', 'released': 'Release date', 'first released': 'Release date', 'release date': 'Release date', 'battery': 'Battery', 'display': 'Display', 'storage': 'Storage', 'memory': 'Memory', 'operating system': 'Operating system', 'soc': 'Chip', 'cpu': 'CPU', 'rear camera': 'Rear camera', 'front camera': 'Front camera', 'weight': 'Weight', 'dimensions': 'Size', 'population': 'Population', 'capital': 'Capital', 'area': 'Area' };
const labelKey = (l) => SAME_LABEL[l.toLowerCase()] || l;

async function runCompare(params = {}, opts = {}) {
  const started = Date.now();
  const query = String(params.query || '').trim().slice(0, 300);
  const items = detectCompare(query);
  if (!items) return { error: 'Write it like “Messi vs Ronaldo” to compare.' };
  const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines };
  const [cards, web] = await Promise.all([
    Promise.all(items.map((it) => wikiCard(it, fetchOpts, { strict: false }).catch(() => null))),
    webSearch(items.join(' vs '), fetchOpts).catch(() => ({ results: [], tried: [], engine: null }))
  ]);
  const order = [];
  const table = new Map();
  cards.forEach((c, i) => {
    if (!c) return;
    for (const f of c.facts) {
      const k = labelKey(f.label);
      if (!table.has(k)) { table.set(k, items.map(() => '')); order.push(k); }
      if (!table.get(k)[i]) table.get(k)[i] = f.value;
    }
  });
  // rows both sides have come first; rows only one side has go to the end
  const rows = order.map((k) => ({ label: k, values: table.get(k) }))
    .sort((a, b) => b.values.filter(Boolean).length - a.values.filter(Boolean).length)
    .slice(0, 24);
  const warnings = [];
  cards.forEach((c, i) => { if (!c) warnings.push(`Could not find a Wikipedia page for “${items[i]}”. Check the spelling or write the full name.`); });
  return {
    mode: 'compare',
    query,
    items,
    cards: cards.map((c, i) => c || { title: items[i], missing: true }),
    rows,
    web: web.results.slice(0, 8).map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
    searches: [{ text: items.join(' vs '), engine: web.engine, tried: web.tried, count: web.results.length }],
    warnings,
    stats: { seconds: Math.round((Date.now() - started) / 100) / 10 }
  };
}

module.exports = { wikiCard, parseInfobox, profileFor, subjectOf, detectCompare, runCompare };
