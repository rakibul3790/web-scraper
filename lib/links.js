'use strict';

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';

// Link finder: open pages (yours, or the ones a search finds) and list every
// link on them, sorted by type (PDF, documents, images, videos, audio,
// downloads, pages). Filter by type and by your words.

const cheerio = require('cheerio');
const { fetchText, mapLimit } = require('./http');
const { isAllowed } = require('./robots');
const { webSearch, normaliseUrl } = require('./search');
const { hostOf, clean } = require('./extract');
const { terms, normalise } = require('./rank');
const { videoIdOf } = require('./video');

const TYPES = {
  pdf: /\.pdf(\?|#|$)/i,
  document: /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv|epub)(\?|#|$)/i,
  image: /\.(jpe?g|png|gif|webp|svg|bmp|avif|tiff?)(\?|#|$)/i,
  video: /\.(mp4|webm|mov|mkv|avi|m4v|m3u8)(\?|#|$)/i,
  audio: /\.(mp3|wav|ogg|m4a|flac|aac|opus)(\?|#|$)/i,
  download: /\.(zip|rar|7z|tar|gz|tgz|apk|exe|msi|dmg|iso|deb|rpm|jar)(\?|#|$)/i
};
const TYPE_NAMES = ['pdf', 'document', 'image', 'video', 'audio', 'download', 'page'];

function linkType(url) {
  for (const [k, re] of Object.entries(TYPES)) if (re.test(url)) return k;
  if (videoIdOf(url)) return 'video';
  return 'page';
}

/** Words in the question that pick a link type ("pdf links", "ডাউনলোড লিংক"...). */
function typeFromQuery(q) {
  const s = String(q || '').toLowerCase();
  if (/(?<![\p{L}])pdfs?(?![\p{L}])|পিডিএফ/u.test(s)) return 'pdf';
  if (/(?<![\p{L}])(images?|photos?|pictures?)(?![\p{L}])|ছবি/u.test(s)) return 'image';
  if (/(?<![\p{L}])(downloads?|apk|zip)(?![\p{L}])|ডাউনলোড/u.test(s)) return 'download';
  if (/(?<![\p{L}])(docs?|documents?|word|excel)(?![\p{L}])|ডকুমেন্ট/u.test(s)) return 'document';
  return '';
}

/** The words to filter by, without "links / give me / pdf..." */
function linkWords(q) {
  const t = String(q || '')
    .replace(/(?<![\p{L}\p{N}])(all|links?|urls?|find|show|give|get|me|list|of|the|from|on|this|page|site|website|pdfs?|downloads?|images?|photos?|documents?|files?)(?![\p{L}\p{N}])/giu, ' ')
    .replace(/লিংক\S*|লিঙ্ক\S*|সব|দাও|দেখাও|খুঁজে|বের|করো|থেকে|পিডিএফ|ডাউনলোড|ছবি|ফাইল/g, ' ');
  return [...new Set(terms(t))];
}

/** Every link on one page. */
function extractLinks(html, pageUrl) {
  const $ = cheerio.load(html);
  const base = $('base[href]').attr('href') ? new URL($('base[href]').attr('href'), pageUrl).toString() : pageUrl;
  const host = hostOf(pageUrl);
  const out = new Map();
  $('a[href]').each((_, el) => {
    const raw = String($(el).attr('href') || '').trim();
    if (!raw || raw.startsWith('#') || /^(javascript|mailto|tel|sms|data):/i.test(raw)) return;
    let url;
    try { url = new URL(raw, base); } catch (_) { return; }
    if (!/^https?:$/.test(url.protocol)) return;
    url.hash = '';
    const href = url.toString();
    const text = clean($(el).text()) || clean($(el).attr('title')) || clean($(el).attr('aria-label')) || clean($(el).find('img').attr('alt'));
    const prev = out.get(href);
    if (prev) { if (!prev.text && text) prev.text = text.slice(0, 200); return; }
    const h = hostOf(href);
    out.set(href, {
      url: href,
      text: text.slice(0, 200),
      type: linkType(href),
      external: !(h === host || h.endsWith('.' + host) || host.endsWith('.' + h)),
      foundOn: pageUrl
    });
  });
  return [...out.values()];
}

/**
 * params: { query, urls, sites, count, linkType, sameSite, maxPages }
 */
const { prepare, passesNames, nameScore, wordCoverage } = require('./names');
const { resolveNames, list: listOf, withNames, sinceOf, matchPercent } = require('./filters');

async function runLinkSearch(params = {}, opts = {}) {
  const started = Date.now();
  const deadline = started + (opts.deadlineMs || 50000);
  const query = String(params.query || '').trim().slice(0, 300);
  const toList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean);
  const directUrls = toList(params.urls).map(normaliseUrl).filter(Boolean).slice(0, 10);
  const sites = toList(params.sites).map((d) => d.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean).slice(0, 5);
  const since = sinceOf(params.since);
  const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines, since };
  const nameFilter = resolveNames(params, query);
  const names = nameFilter.names;
  const excl = listOf(params.excludeWords).map((w) => w.toLowerCase());
  const dropped = { name: 0, date: 0, excluded: 0 };
  const auto = !params.count || params.count === 'auto';
  const want = auto ? 40 : Math.max(1, Math.min(200, parseInt(params.count, 10) || 40));
  const type = TYPE_NAMES.includes(params.linkType) ? params.linkType : (typeFromQuery(query) || 'all');
  const words = linkWords(query);
  const searches = [];
  const warnings = [];

  if (!query && !directUrls.length) return { error: 'Paste a page link in "Read these links", or type what the links should be about.' };

  let targets = directUrls.map((u) => ({ url: u, title: '' }));
  if (!targets.length) {
    const maxPages = Math.max(1, Math.min(8, parseInt(params.maxPages, 10) || 5));
    const topic = withNames(words.length ? words.join(' ') : query, names, nameFilter.exact);
    const siteList = sites.length ? sites : [null];
    for (const s of siteList) {
      const text = topic + (type === 'pdf' ? ' filetype:pdf' : '') + (s ? ' site:' + s : '');
      const r = await webSearch(text, fetchOpts);
      searches.push({ text, engine: r.engine, tried: r.tried, count: r.results.length });
      for (const res of r.results.slice(0, Math.ceil(maxPages / siteList.length))) targets.push({ url: res.url, title: res.title, direct: true });
    }
    if (!targets.length) warnings.push('The search engines gave no results (they may be blocking this server for a while). Paste a page link in "Read these links" instead.');
  }

  const all = [];
  const pages = await mapLimit(targets, 4, async (t) => {
    const page = { url: t.url, title: t.title, status: 'ok', note: '', count: 0 };
    // search results that are themselves files (a PDF, an image...) count as links
    if (t.direct && linkType(t.url) !== 'page') {
      all.push({ url: t.url, text: t.title || '', type: linkType(t.url), external: true, foundOn: 'search' });
      page.status = 'file'; page.note = 'A file, listed as a link.'; page.count = 1;
      return page;
    }
    if (Date.now() > deadline - 3000) { page.status = 'skipped'; page.note = 'Out of time.'; return page; }
    if (!(await isAllowed(t.url, fetchOpts))) { page.status = 'skipped'; page.note = 'The site asks bots not to read this page (robots.txt).'; return page; }
    const tmo = () => Math.min(10000, Math.max(2000, deadline - Date.now() - 2000));
    let r = await fetchText(t.url, { ...fetchOpts, timeoutMs: tmo() });
    // Some sites (e.g. Wikipedia) refuse a browser-looking visitor from a server but accept an honest bot name.
    if ((r.status === 403 || r.status === 429) && Date.now() < deadline - 3000) {
      const r2 = await fetchText(t.url, { ...fetchOpts, timeoutMs: tmo(), userAgent: BOT_UA });
      if (r2.ok && !r2.blocked) r = r2;
    }
    if (r.error) { page.status = 'failed'; page.note = 'Could not open: ' + r.error; return page; }
    if (r.blocked) { page.status = 'blocked'; page.note = `The site blocked automatic reading (HTTP ${r.status}).`; return page; }
    if (!r.ok || !r.isText) { page.status = 'failed'; page.note = `The site answered HTTP ${r.status}.`; return page; }
    const links = extractLinks(r.body, r.url || t.url);
    const $ = cheerio.load(r.body);
    page.title = clean($('title').first().text()) || t.title;
    page.count = links.length;
    all.push(...links);
    return page;
  });

  // filter and rank
  const seen = new Set();
  let links = [];
  for (const l of all) {
    if (seen.has(l.url)) continue;
    seen.add(l.url);
    if (type !== 'all' && l.type !== type) continue;
    if (params.sameSite && l.external) continue;
    const label = l.text + ' ' + decodeURIComponentSafe(l.url).replace(/[/\-_.?=&]+/g, ' ');
    if (excl.length && excl.some((w) => label.toLowerCase().includes(w))) { dropped.excluded++; continue; }
    if (names.length && !passesNames(prepare(label), names, nameFilter.exact)) { dropped.name++; continue; }
    let score = 0;
    if (words.length) {
      const hay = new Set(terms(l.text + ' ' + decodeURIComponentSafe(l.url).replace(/[/\-_.?=&]+/g, ' ')));
      score = words.filter((w) => hay.has(w)).length / words.length;
      if (!directUrls.length && score === 0) continue; // searched pages: keep only links about your words
    }
    const lp = prepare(label);
    const match = (words.length || names.length) ? matchPercent(names.length ? nameScore(lp, names) : 1, wordCoverage(lp, words), names.length > 0) : undefined;
    links.push({ ...l, score: Math.round(score * 100) / 100, match });
  }
  // when you gave the page yourself and typed words, links with your words come first
  links.sort((a, b) => b.score - a.score);
  const total = links.length;
  links = links.slice(0, want);

  const byType = {};
  for (const l of all) byType[l.type] = (byType[l.type] || 0) + 1;
  if (!total && pages.some((p) => p.status === 'ok')) warnings.push(type !== 'all' ? `No ${type} links found on these pages.` : 'No matching links found on these pages.');
  if (pages.length && !pages.some((p) => p.status === 'ok' || p.status === 'file')) warnings.push('None of the pages could be read from this server. Some sites block cloud servers like Vercel; on your own computer (npm start) they usually open.');

  return {
    mode: 'links',
    query,
    linkType: type,
    words,
    searches,
    filter: { names, exact: nameFilter.exact, guessed: nameFilter.guessed, since, dropped },
    pages,
    links,
    total,
    byType,
    warnings,
    stats: { links: links.length, pages: pages.filter((p) => p.status === 'ok').length, seconds: Math.round((Date.now() - started) / 100) / 10 }
  };
}

function decodeURIComponentSafe(s) { try { return decodeURIComponent(s); } catch (_) { return s; } }

module.exports = { runLinkSearch, extractLinks, linkType, typeFromQuery, linkWords, TYPE_NAMES };
