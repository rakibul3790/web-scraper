'use strict';

// Free web search without any API key.
// Tries DuckDuckGo (HTML version) first, then Bing, then Mojeek.
// Each engine returns [{ title, url, snippet }].

const cheerio = require('cheerio');
const { fetchText } = require('./http');
const { terms } = require('./rank');
const { editDistance } = require('./names');

function cleanText(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function normaliseUrl(u) {
  try {
    const url = new URL(u);
    if (!/^https?:$/.test(url.protocol)) return null;
    url.hash = '';
    return url.toString();
  } catch (_) {
    return null;
  }
}

// DuckDuckGo wraps links like //duckduckgo.com/l/?uddg=<encoded url>&rut=...
function decodeDdgHref(href) {
  if (!href) return null;
  let h = href.startsWith('//') ? 'https:' + href : href;
  try {
    const u = new URL(h, 'https://duckduckgo.com');
    if (u.hostname.endsWith('duckduckgo.com') && u.searchParams.get('uddg')) {
      return normaliseUrl(u.searchParams.get('uddg'));
    }
    if (u.hostname.endsWith('duckduckgo.com')) return null; // internal link / ad
    return normaliseUrl(u.toString());
  } catch (_) {
    return null;
  }
}

// Bing sometimes wraps links like https://www.bing.com/ck/a?...&u=a1<base64url>
function decodeBingHref(href) {
  if (!href) return null;
  try {
    const u = new URL(href, 'https://www.bing.com');
    if (u.hostname.endsWith('bing.com') && u.pathname.startsWith('/ck/')) {
      const enc = u.searchParams.get('u');
      if (enc && enc.startsWith('a1')) {
        const b64 = enc.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        return normaliseUrl(Buffer.from(b64, 'base64').toString('utf8'));
      }
      return null;
    }
    if (u.hostname.endsWith('bing.com') || u.hostname.endsWith('microsoft.com')) return null;
    return normaliseUrl(u.toString());
  } catch (_) {
    return null;
  }
}

function parseDuckDuckGo(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('.result, .web-result').each((_, el) => {
    const $el = $(el);
    if ($el.hasClass('result--ad') || $el.find('.badge--ad').length) return;
    const a = $el.find('a.result__a').first();
    const url = decodeDdgHref(a.attr('href'));
    if (!url) return;
    out.push({
      title: cleanText(a.text()),
      url,
      snippet: cleanText($el.find('.result__snippet').first().text())
    });
  });
  // lite.duckduckgo.com layout
  if (!out.length) {
    $('a.result-link').each((_, el) => {
      const a = $(el);
      const url = decodeDdgHref(a.attr('href'));
      if (!url) return;
      const snippet = cleanText(a.closest('tr').nextAll('tr').find('.result-snippet').first().text());
      out.push({ title: cleanText(a.text()), url, snippet });
    });
  }
  return out;
}

function parseBing(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('li.b_algo').each((_, el) => {
    const $el = $(el);
    const a = $el.find('h2 a').first();
    const url = decodeBingHref(a.attr('href'));
    if (!url) return;
    out.push({
      title: cleanText(a.text()),
      url,
      snippet: cleanText($el.find('.b_caption p, p.b_lineclamp2, p.b_lineclamp3, p.b_lineclamp4, .b_snippet').first().text())
    });
  });
  return out;
}

// Yahoo wraps links like https://r.search.yahoo.com/.../RU=<encoded url>/RK=...
function decodeYahooHref(href) {
  if (!href) return null;
  const m = href.match(/\/RU=([^/]+)\//);
  if (m) { try { return normaliseUrl(decodeURIComponent(m[1])); } catch (_) { return null; } }
  try {
    const u = new URL(href);
    if (/(^|\.)yahoo\.com$/.test(u.hostname) || /bing\.com$/.test(u.hostname)) return null;
    return normaliseUrl(u.toString());
  } catch (_) { return null; }
}

function parseYahoo(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('div.algo, li div.dd.algo, .algo-sr').each((_, el) => {
    const $el = $(el);
    const a = $el.find('h3 a, .compTitle a').first();
    const url = decodeYahooHref(a.attr('href'));
    if (!url) return;
    // the link holds a small breadcrumb <span> before the real title
    let title = cleanText(a.contents().filter((__, n) => n.type === 'text').map((__, n) => n.data).get().join(' '));
    if (!title) title = cleanText(a.attr('aria-label') || a.text());
    out.push({ title, url, snippet: cleanText($el.find('.compText, p').first().text()) });
  });
  const seen = new Set();
  return out.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)));
}

function parseMojeek(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('ul.results-standard > li, .results-standard li').each((_, el) => {
    const $el = $(el);
    const a = $el.find('a.title, h2 a').first();
    const url = normaliseUrl(a.attr('href') || '');
    if (!url) return;
    out.push({ title: cleanText(a.text()), url, snippet: cleanText($el.find('p.s').first().text()) });
  });
  return out;
}

function parseWikipedia(json, lang) {
  let data;
  try { data = JSON.parse(json); } catch (_) { return []; }
  const hits = (data && data.query && data.query.search) || [];
  return hits.map((h) => ({
    title: cleanText(h.title),
    url: `https://${lang}.wikipedia.org/wiki/` + encodeURIComponent(String(h.title).replace(/ /g, '_')),
    snippet: cleanText(String(h.snippet || '').replace(/<[^>]+>/g, ''))
  }));
}

function parseMarginalia(json) {
  let data;
  try { data = JSON.parse(json); } catch (_) { return []; }
  const hits = (data && data.results) || [];
  return hits
    .filter((h) => h && /^https?:\/\//.test(String(h.url || '')))
    .map((h) => ({ title: cleanText(h.title || h.url), url: String(h.url), snippet: cleanText(h.description || '') }));
}

/** Bing's RSS answer for a web search: plain items, the same index as the page. */
function parseBingRss(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const out = [];
  $('item').each((_, el) => {
    const $el = $(el);
    const url = normaliseUrl($el.children('link').first().text().trim());
    const title = cleanText($el.children('title').first().text());
    if (!url || !title || /(^|\.)bing\.com$/.test(new URL(url).hostname)) return;
    out.push({ title, url, snippet: cleanText(cheerio.load('<i>' + $el.children('description').first().text() + '</i>')('i').text()), date: $el.children('pubDate').first().text().trim() || undefined });
  });
  return out;
}

/** Brave Search result page. */
function parseBrave(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('[data-type="web"]').each((_, el) => {
    const $el = $(el);
    const a = $el.find('a[href^="http"]').first();
    const url = normaliseUrl(a.attr('href'));
    if (!url || /(^|\.)brave\.com$/.test(new URL(url).hostname)) return;
    const title = cleanText($el.find('.title, .snippet-title').first().text() || a.text());
    const snippet = cleanText($el.find('.snippet-description, .generic-snippet, .description').first().text());
    if (title) out.push({ title, url, snippet });
  });
  return out;
}

function bingUsedQuery(html) {
  const m = html.match(/id="sb_form_q"[^>]*value="([^"]*)"/) || html.match(/value="([^"]*)"[^>]*id="sb_form_q"/);
  return m ? cheerio.load('<i>' + m[1] + '</i>')('i').text() : null;
}

const isBangla = (q) => /[ঀ-৿]/.test(q);

// How recent: each engine's own way to ask for it.
const DDG_DF = { day: 'd', week: 'w', month: 'm', year: 'y' };
const BING_DF = { day: '&filters=ex1%3a%22ez1%22', week: '&filters=ex1%3a%22ez2%22', month: '&filters=ex1%3a%22ez3%22' };
const YAHOO_DF = { day: '&age=1d&btf=d', week: '&age=1w&btf=w', month: '&age=1m&btf=m', year: '&age=1y&btf=y' };
const df = (o) => (o && DDG_DF[o.since] ? o.since : null);

const ENGINES = [
  {
    name: 'DuckDuckGo',
    request: (q, o) => ({ url: 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q) + '&kl=wt-wt' + (df(o) ? '&df=' + DDG_DF[df(o)] : '') }),
    parse: parseDuckDuckGo
  },
  {
    name: 'DuckDuckGo Lite',
    request: (q, o) => ({
      url: 'https://lite.duckduckgo.com/lite/',
      method: 'POST',
      body: 'q=' + encodeURIComponent(q) + '&kl=wt-wt' + (df(o) ? '&df=' + DDG_DF[df(o)] : ''),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://lite.duckduckgo.com/' }
    }),
    parse: parseDuckDuckGo
  },
  {
    name: 'Bing',
    request: (q, o) => ({ url: 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&count=20&setlang=en&mkt=en-US&form=QBLH' + (df(o) && BING_DF[df(o)] ? BING_DF[df(o)] : '') }),
    parse: parseBing,
    check: (html, q) => {
      const used = bingUsedQuery(html);
      return used && used.trim().toLowerCase() !== q.trim().toLowerCase() ? 'searched “' + used + '” instead' : '';
    }
  },
  {
    name: 'Yahoo',
    request: (q, o) => ({ url: 'https://search.yahoo.com/search?p=' + encodeURIComponent(q) + '&ei=UTF-8&fr=fp-tts' + (df(o) ? YAHOO_DF[df(o)] : '') }),
    parse: parseYahoo
  },
  {
    name: 'Mojeek',
    request: (q) => ({ url: 'https://www.mojeek.com/search?q=' + encodeURIComponent(q) }),
    parse: parseMojeek,
    noDates: true
  },
  {
    // Marginalia's free public API (no sign-up). Small independent index, but it answers servers.
    name: 'Marginalia',
    request: (q) => ({ url: 'https://api.marginalia.nu/public/search/' + encodeURIComponent(q) + '?count=12', timeoutMs: 7000, userAgent: 'WebScraperBot/1.0 (personal research tool; Node.js)' }),
    parse: parseMarginalia,
    noDates: true
  },
  {
    // Wikipedia's own free search (official, no key). Good for facts; skipped when you limit to other sites.
    name: 'Wikipedia',
    request: (q) => {
      const lang = isBangla(q) ? 'bn' : 'en';
      const clean = q.replace(/\s-\S+/g, '').replace(/(site|filetype):\S+/g, '').trim();
      return {
        url: `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=5&srsearch=` + encodeURIComponent(clean),
        lang,
        userAgent: 'WebScraperBot/1.0 (personal research tool; Node.js)',
        headers: { 'Api-User-Agent': 'WebScraperBot/1.0 (personal research tool)' }
      };
    },
    parse: (body, req) => parseWikipedia(body, req.lang),
    onlyWhen: (q) => !/site:/.test(q) || /site:(\w+\.)?wikipedia\.org/.test(q),
    noDates: true
  }
];

// How well does a result fit the words you asked for? (0..1)
function relevance(result, qTerms) {
  if (!qTerms.length) return 1;
  const hay = new Set(terms(result.title + ' ' + result.snippet + ' ' + decodeURIComponent(result.url).replace(/[\/\-_.]/g, ' ')));
  // a small spelling slip in a long word still fits ("shipuden" / "shippuden")
  const near = (t) => t.length >= 6 && [...hay].some((h) => Math.abs(h.length - t.length) <= 2 && h[0] === t[0] && editDistance(h, t, 2) <= (Math.min(h.length, t.length) >= 7 ? 2 : 1));
  const fit = qTerms.filter((t) => hay.has(t) || near(t)).length / qTerms.length;
  // a model name with letters and digits ("S24", "RTX4090") must be there: a page about the M21 isn't about the S24
  const models = qTerms.filter((t) => /^(?=.*[a-z])(?=.*\d)[a-z0-9]{2,10}$/.test(t));
  if (models.some((t) => !hay.has(t))) return Math.min(fit, 0.3);
  return fit;
}

/**
 * Search the web. Asks all engines at once, throws away engines whose
 * results don't fit your words (some engines answer robots with junk),
 * then mixes the good results, best fitting first.
 * Returns { engine, results, tried: [{engine, status, note}] }
 */
async function webSearch(query, opts = {}) {
  // fitQuery: the words results must fit, when the search text has extra helper words ("watch online")
  const qTerms = [...new Set(terms((opts.fitQuery || query).replace(/(site|filetype):\S+/g, '').replace(/(^|\s)-\S+/g, ' ')))];
  const engines = (opts.engines ? ENGINES.filter((e) => opts.engines.includes(e.name)) : ENGINES)
    .filter((e) => !e.onlyWhen || e.onlyWhen(query))
    .filter((e) => !(df(opts) && e.noDates));

  const runs = await Promise.all(engines.map(async (engine) => {
    const req = engine.request(query, opts);
    const r = await fetchText(req.url, { ...opts, method: req.method, body: req.body, headers: req.headers, userAgent: req.userAgent, timeoutMs: opts.searchTimeoutMs || req.timeoutMs || 8000 });
    const out = { engine: engine.name, status: r.status, results: [], note: '' };
    if (r.error) { out.note = r.error; return out; }
    const marker = /<item>|data-type="web"|result__a|result-link|b_algo|results-standard|"search":|"results":|class="[^"]*algo/;
    if ((r.blocked || !r.ok) && !marker.test(r.body)) { out.note = (r.blocked ? 'blocked us' : 'no results') + ' (HTTP ' + r.status + ')'; return out; }
    let results = [];
    try { results = engine.parse(r.body, req); } catch (e) { out.note = 'could not read results'; return out; }
    const seen = new Set();
    results = results.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)));
    const problem = engine.check ? engine.check(r.body, query) : '';
    results.forEach((x) => { x.fit = relevance(x, qTerms); });
    const top = results.slice(0, 8);
    const goodCount = top.filter((x) => x.fit >= 0.5).length;
    if (problem) { out.note = problem + ' — ignored'; return out; }
    if (results.length && goodCount === 0) {
      out.note = `${results.length} results, but they don't match your words — ignored`;
      return out;
    }
    out.results = results;
    out.note = results.length + ' results';
    return out;
  }));

  // Mix: take results round-robin from engines that gave good results, keep the best fitting.
  const good = runs.filter((r) => r.results.length);
  const merged = [];
  const seen = new Set();
  const maxLen = Math.max(0, ...good.map((r) => r.results.length));
  for (let i = 0; i < maxLen; i++) {
    for (const r of good) {
      const x = r.results[i];
      if (!x || seen.has(x.url)) continue;
      if (qTerms.length > 1 && x.fit < 0.25) continue;
      seen.add(x.url);
      merged.push({ ...x, engine: r.engine });
    }
  }
  merged.sort((a, b) => b.fit - a.fit); // stable: keeps engine order among equals
  return {
    engine: good.length ? good.map((r) => r.engine).join(' + ') : null,
    results: merged,
    tried: runs.map(({ engine, status, note }) => ({ engine, status, note }))
  };
}

/** Build the text sent to the search engine from the form fields. */
function buildSearchQuery({ query, mustWords = [], excludeWords = [], site }) {
  const parts = [query.trim()];
  for (const w of mustWords) parts.push(`"${w}"`);
  for (const w of excludeWords) parts.push('-' + (w.includes(' ') ? `"${w}"` : w));
  if (site) parts.push('site:' + site);
  return parts.filter(Boolean).join(' ');
}

module.exports = {
  webSearch,
  buildSearchQuery,
  parseDuckDuckGo,
  parseBing,
  parseMojeek,
  parseYahoo,
  decodeYahooHref,
  parseWikipedia,
  parseMarginalia,
  parseBingRss,
  parseBrave,
  bingUsedQuery,
  decodeDdgHref,
  decodeBingHref,
  normaliseUrl,
  ENGINES
};
