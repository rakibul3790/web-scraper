'use strict';

// The whole job in one place:
// 1. search the web (or use the links you gave)
// 2. read each page (only if robots.txt allows it)
// 3. pull out text, automatic facts and your rule fields
// 4. rank the parts that match what you asked for and build a short summary

const { fetchText, mapLimit } = require('./http');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const { isAllowed } = require('./robots');
const { webSearch, buildSearchQuery, normaliseUrl } = require('./search');
const { extractPage, hostOf } = require('./extract');
const { rankPassages, summarise, pageScore, normalise } = require('./rank');

const SKIP_EXT = /\.(pdf|zip|rar|7z|exe|apk|dmg|mp4|mp3|wav|avi|mov|mkv|jpg|jpeg|png|gif|webp|svg|docx?|xlsx?|pptx?)(\?|#|$)/i;

function toList(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v).split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
}

function cleanDomain(d) {
  return d.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '').trim();
}

function onSite(url, sites) {
  if (!sites.length) return true;
  const h = hostOf(url);
  return sites.some((s) => h === s || h.endsWith('.' + s));
}

/**
 * params: {
 *   query: string, sites: string[]|string, urls: string[]|string,
 *   mustWords, excludeWords, maxPages: number, rules: object
 * }
 * opts: { fetchImpl, now, deadlineMs, engines }
 */
async function runScrape(params = {}, opts = {}) {
  const started = Date.now();
  const deadline = started + (opts.deadlineMs || 50000);
  const query = String(params.query || '').trim().slice(0, 300);
  const sites = toList(params.sites).map(cleanDomain).filter(Boolean).slice(0, 5);
  const directUrls = toList(params.urls).map(normaliseUrl).filter(Boolean).slice(0, 15);
  const mustWords = toList(params.mustWords).slice(0, 10);
  const excludeWords = toList(params.excludeWords).slice(0, 10);
  const maxPages = Math.max(1, Math.min(12, parseInt(params.maxPages, 10) || 6));
  const rules = params.rules && typeof params.rules === 'object' ? params.rules : {};
  const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines };

  if (!query && !directUrls.length) {
    return { error: 'Type what you want to find, or paste at least one link.' };
  }

  const warnings = [];
  const searches = [];
  const targets = []; // { url, title, snippet, from }
  const seen = new Set();
  const addTarget = (t) => {
    if (!t.url || seen.has(t.url)) return;
    if (SKIP_EXT.test(t.url)) return;
    seen.add(t.url);
    targets.push(t);
  };

  directUrls.forEach((u) => addTarget({ url: u, title: '', snippet: '', from: 'your link' }));

  if (query && targets.length < maxPages) {
    const siteList = sites.length ? sites : [null];
    const perSite = Math.max(2, Math.ceil((maxPages - targets.length) / siteList.length));
    for (const site of siteList) {
      const sq = buildSearchQuery({ query, mustWords, excludeWords, site });
      let r = await webSearch(sq, fetchOpts);
      // Too strict? Try again without the must/exclude words in the search text
      // (they are still applied when ranking the pages).
      if (!r.results.length && (mustWords.length || excludeWords.length)) {
        const sq2 = buildSearchQuery({ query, site });
        const r2 = await webSearch(sq2, fetchOpts);
        searches.push({ text: sq, engine: r.engine, tried: r.tried, count: 0 });
        r = r2;
        searches.push({ text: sq2, engine: r.engine, tried: r.tried, count: r.results.length });
      } else {
        searches.push({ text: sq, engine: r.engine, tried: r.tried, count: r.results.length });
      }
      let n = 0;
      for (const res of r.results) {
        if (!onSite(res.url, site ? [site] : sites)) continue;
        if (n >= perSite) break;
        const before = targets.length;
        addTarget({ ...res, from: res.engine || r.engine });
        if (targets.length > before) n++;
      }
    }
    if (!targets.length) {
      warnings.push('The search engines gave no results (they may be blocking this server for a while). Try other words, or paste links in "Read these links".');
    }
  }

  const work = targets.slice(0, Math.max(maxPages, directUrls.length));

  const pages = await mapLimit(work, 4, async (t, idx) => {
    const page = { index: idx, url: t.url, title: t.title, snippet: t.snippet, from: t.from, status: 'ok', note: '' };
    if (Date.now() > deadline) { page.status = 'skipped'; page.note = 'Out of time — try fewer pages.'; return page; }
    if (!(await isAllowed(t.url, fetchOpts))) {
      page.status = 'skipped';
      page.note = 'This site asks bots not to read this page (robots.txt), so it was skipped.';
      return page;
    }
    const tmo = () => Math.min(10000, Math.max(2000, deadline - Date.now()));
    let r = await fetchText(t.url, { ...fetchOpts, timeoutMs: tmo() });
    // Some sites (e.g. Wikipedia) refuse a browser-looking visitor from a server but accept an honest bot name.
    if ((r.status === 403 || r.status === 429) && Date.now() < deadline - 3000) {
      const r2 = await fetchText(t.url, { ...fetchOpts, timeoutMs: tmo(), userAgent: BOT_UA });
      if (r2.ok && !r2.blocked) r = r2;
    }
    if (r.error) { page.status = 'failed'; page.note = 'Could not open: ' + r.error; return page; }
    if (r.blocked) { page.status = 'blocked'; page.note = `The site blocked automatic reading (HTTP ${r.status}).`; return page; }
    if (!r.ok) { page.status = 'failed'; page.note = `The site answered HTTP ${r.status}.`; return page; }
    if (!r.isText || !r.body) { page.status = 'failed'; page.note = 'Not a web page (' + (r.contentType || 'unknown type') + ').'; return page; }
    page.finalUrl = r.url;
    try {
      const ex = extractPage(r.body, r.url || t.url, rules);
      page.facts = ex.facts;
      page.title = ex.facts.title || t.title || hostOf(t.url);
      page.passagesAll = ex.passages;
      page.rule = ex.rule;
      page.lang = ex.lang;
      if (!ex.passages.length && !(ex.rule && (ex.rule.items.length || Object.keys(ex.rule.fields).length))) {
        page.status = 'empty';
        page.note = 'No readable text (the page may need JavaScript to show its content).';
      }
    } catch (e) {
      page.status = 'failed';
      page.note = 'Could not read the page: ' + e.message;
    }
    return page;
  });

  // Must-include words: drop pages that don't contain them at all.
  const mustNorm = mustWords.map(normalise);
  for (const p of pages) {
    if (p.status !== 'ok' || !mustNorm.length) continue;
    const whole = normalise((p.title || '') + ' ' + (p.passagesAll || []).map((x) => x.text).join(' '));
    const missing = mustNorm.filter((w) => !whole.includes(w));
    if (missing.length) { p.status = 'filtered'; p.note = 'Missing the must-include word(s): ' + missing.join(', '); }
  }

  // Rank all passages together so scores compare across pages.
  const pool = [];
  for (const p of pages) {
    if (p.status !== 'ok') continue;
    for (const x of p.passagesAll || []) pool.push({ ...x, pageIndex: p.index, url: p.finalUrl || p.url, pageTitle: p.title });
  }
  const ranked = query ? rankPassages(pool, query, { mustWords, excludeWords }) : pool.map((x) => ({ ...x, score: 0 }));

  for (const p of pages) {
    const mine = ranked.filter((x) => x.pageIndex === p.index);
    p.passages = mine.slice(0, 5).map(({ text, section, score }) => ({ text, section, score }));
    const snippetHit = p.snippet && query ? Math.min(1, rankPassages([{ text: p.snippet }], query).length) : 0;
    p.score = p.status === 'ok' ? pageScore(mine, snippetHit) : 0;
    p.passageCount = (p.passagesAll || []).length;
    delete p.passagesAll;
  }

  const ok = pages.filter((p) => p.status === 'ok').sort((a, b) => b.score - a.score);
  const others = pages.filter((p) => p.status !== 'ok');

  // Items found by your list rules, with where they came from
  const items = [];
  for (const p of ok) {
    if (p.rule && p.rule.items) for (const it of p.rule.items) items.push({ ...it, _source: p.finalUrl || p.url });
  }

  if (ok.length === 0 && targets.length) warnings.push('None of the pages could be read. Try other sites or paste different links.');

  return {
    query,
    sites,
    mustWords,
    excludeWords,
    searches,
    summary: query ? summarise(ranked, query, 5) : [],
    top: ranked.slice(0, 12).map(({ text, section, score, url, pageTitle }) => ({ text, section, score, url, pageTitle })),
    items: items.slice(0, 500),
    pages: [...ok, ...others],
    warnings,
    stats: {
      searched: targets.length,
      read: ok.length,
      skipped: others.length,
      seconds: Math.round((Date.now() - started) / 100) / 10
    }
  };
}

module.exports = { runScrape, toList };
