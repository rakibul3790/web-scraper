'use strict';

// Free web search without any API key.
// Tries DuckDuckGo (HTML version) first, then Bing, then Mojeek.
// Each engine returns [{ title, url, snippet }].

const cheerio = require('cheerio');
const { fetchText } = require('./http');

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

const ENGINES = [
  {
    name: 'DuckDuckGo',
    url: (q) => 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q) + '&kl=wt-wt',
    parse: parseDuckDuckGo
  },
  {
    name: 'Bing',
    url: (q) => 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&count=20&setlang=en',
    parse: parseBing
  },
  {
    name: 'Mojeek',
    url: (q) => 'https://www.mojeek.com/search?q=' + encodeURIComponent(q),
    parse: parseMojeek
  }
];

/**
 * Search the web. Tries each engine until one gives results.
 * Returns { engine, results, tried: [{engine, status, note}] }
 */
async function webSearch(query, opts = {}) {
  const tried = [];
  const engines = opts.engines
    ? ENGINES.filter((e) => opts.engines.includes(e.name))
    : ENGINES;
  for (const engine of engines) {
    const r = await fetchText(engine.url(query), { ...opts, timeoutMs: opts.searchTimeoutMs || 8000 });
    if (r.error) { tried.push({ engine: engine.name, status: 0, note: r.error }); continue; }
    if (r.blocked && !/result__a|b_algo|results-standard/.test(r.body)) {
      tried.push({ engine: engine.name, status: r.status, note: 'blocked or asked for a captcha' });
      continue;
    }
    let results = [];
    try { results = engine.parse(r.body); } catch (e) { tried.push({ engine: engine.name, status: r.status, note: 'could not read results' }); continue; }
    // de-duplicate
    const seen = new Set();
    results = results.filter((x) => (seen.has(x.url) ? false : (seen.add(x.url), true)));
    tried.push({ engine: engine.name, status: r.status, note: results.length + ' results' });
    if (results.length) return { engine: engine.name, results, tried };
  }
  return { engine: null, results: [], tried };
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
  decodeDdgHref,
  decodeBingHref,
  normaliseUrl,
  ENGINES
};
