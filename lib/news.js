'use strict';

// Latest news from many sites at once, from the free public news feeds (RSS)
// of Bing News and Google News, no key. The same story from several sites is
// shown once, with the other sites under it.

const cheerio = require('cheerio');
const { fetchText } = require('./http');
const { isAllowed } = require('./robots');
const { webSearch } = require('./search');
const { terms } = require('./rank');
const { prepare, wordCoverage } = require('./names');
const { groupSame, trustOf, hostOf } = require('./trust');

const NEWS_RE = /(?<![\p{L}\p{N}])(news|headlines?|latest|breaking|update|updates|খবর|সংবাদ|আজকের খবর|সর্বশেষ|লেটেস্ট|নিউজ|আপডেট)(?![\p{L}\p{N}])/iu;
const isBangla = (s) => /[ঀ-৿]/.test(s);

function detectNews(query) { return NEWS_RE.test(String(query || '')); }
function newsTopic(query) {
  return String(query || '').replace(new RegExp(NEWS_RE.source, 'giu'), ' ').replace(/(?<![\p{L}\p{N}])(today|todays|today's|now|আজ|আজকে|এখন|এর|সম্পর্কে|নিয়ে|দাও|দেখাও|চাই)(?![\p{L}\p{N}])/giu, ' ').replace(/\s+/g, ' ').trim();
}

/** Items of an RSS feed: title, link, date, source. */
function parseRss(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const out = [];
  $('item').each((_, el) => {
    const $el = $(el);
    const t = (s) => $el.children(s).first().text().trim();
    let title = t('title');
    let source = $el.children('source').first().text().trim() || t('News\\:Source') || '';
    const sourceUrl = $el.children('source').first().attr('url') || '';
    // Google News puts " - Site name" at the end of each title
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    const desc = cheerio.load('<i>' + t('description') + '</i>')('i').text().replace(/\s+/g, ' ').trim();
    const image = $el.children('News\\:Image').first().text().trim() || $el.find('media\\:content, enclosure').first().attr('url') || '';
    let link = t('link');
    // Bing wraps links: ...apiclick.aspx?...&url=<real link>
    try { const u = new URL(link); const real = u.searchParams.get('url'); if (/bing\.com$/.test(u.hostname) && real) link = real; } catch (_) { /* keep */ }
    if (!title || !/^https?:\/\//.test(link)) return;
    out.push({ title, url: link, date: t('pubDate') || null, source: source || hostOf(sourceUrl || link), sourceUrl, snippet: desc.slice(0, 260), image: /^https?:\/\//.test(image) ? image.replace(/^http:\/\/(www\.)?bing\.com\//, 'https://www.bing.com/') : '' });
  });
  return out;
}

function feedsFor(topic) {
  const q = encodeURIComponent(topic);
  const bn = isBangla(topic);
  return [
    { name: 'Bing News', url: `https://www.bing.com/news/search?q=${q}&format=rss${bn ? '&setlang=bn' : '&setlang=en'}` },
    { name: 'Bing News (latest)', url: `https://www.bing.com/news/search?q=${q}&format=rss&qft=sortbydate%3d%221%22${bn ? '&setlang=bn&cc=BD' : '&setlang=en'}` },
    { name: 'Bing News (Bangladesh)', url: `https://www.bing.com/news/search?q=${q}&format=rss&cc=BD&setlang=${bn ? 'bn' : 'en'}&mkt=en-IN` },
    { name: 'Google News', url: bn ? `https://news.google.com/rss/search?q=${q}&hl=bn&gl=BD&ceid=BD:bn` : `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en` }
  ];
}

const SINCE_MS = { day: 86400000, week: 7 * 86400000, month: 31 * 86400000, year: 366 * 86400000 };

async function runNewsSearch(params = {}, opts = {}) {
  const started = Date.now();
  const now = opts.now || Date.now();
  const query = String(params.query || '').trim().slice(0, 300);
  if (!query) return { error: 'Type what the news should be about.' };
  // "আজকের খবর" / "latest news" with no topic: the main headlines
  const general = !newsTopic(query);
  const topic = newsTopic(query) || (isBangla(query) ? 'বাংলাদেশ' : 'world');
  const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines };
  const sources = [];
  const all = [];
  await Promise.all(feedsFor(topic).map(async (f) => {
    if (!(await isAllowed(f.url, fetchOpts))) { sources.push({ name: f.name, found: 0, note: 'its robots.txt asks bots not to read the feed' }); return; }
    const r = await fetchText(f.url, { ...fetchOpts, timeoutMs: 9000, headers: { Accept: 'application/rss+xml, application/xml, text/xml' } });
    if (!r.ok || !r.body) { sources.push({ name: f.name, found: 0, note: r.error || 'answered HTTP ' + r.status }); return; }
    const items = parseRss(r.body);
    sources.push({ name: f.name, found: items.length, note: '' });
    items.forEach((it, i) => all.push({ ...it, feed: f.name, pos: i }));
  }));
  // Nothing from the feeds: use the web search for recent pages.
  const searches = [];
  if (!all.length) {
    const r = await webSearch(topic + ' news', { ...fetchOpts, since: 'week' });
    searches.push({ text: topic + ' news', engine: r.engine, tried: r.tried, count: r.results.length });
    r.results.forEach((x, i) => all.push({ title: x.title, url: x.url, snippet: x.snippet, source: hostOf(x.url), date: null, feed: r.engine, pos: i }));
  }

  // the same story can come from more than one feed: keep the first copy
  const seenUrl = new Set();
  const uniq = all.filter((n) => { const k = n.url.replace(/[?#].*$/, '').replace(/\/$/, ''); if (seenUrl.has(k)) return false; seenUrl.add(k); return true; });
  all.length = 0; all.push(...uniq);
  const tTerms = general ? [] : [...new Set(terms(topic))];
  const since = SINCE_MS[params.since] ? params.since : 'any';
  let dropped = 0;
  const fit = all.filter((n) => {
    const cov = tTerms.length ? wordCoverage(prepare(n.title + ' ' + n.snippet), tTerms) : 1;
    n.match = Math.round(cov * 100);
    if (cov < 0.5) { dropped++; return false; }
    if (since !== 'any' && n.date) { const t = Date.parse(n.date); if (!Number.isNaN(t) && t < now - SINCE_MS[since]) { dropped++; return false; } }
    return true;
  });
  // newest first, then the place each feed gave it
  fit.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0) || a.pos - b.pos);
  const grouped = groupSame(fit, (n) => n.title, (n) => n.url, 0.6).map((n) => ({
    title: n.title, url: n.url, source: n.source, date: n.date, snippet: n.snippet, image: n.image || '', match: n.match,
    trust: trustOf(n.sourceUrl || n.url) || undefined,
    more: (n.alsoOn || []).map((u) => { const o = fit.find((x) => x.url === u); return { url: u, source: o ? o.source : hostOf(u) }; })
  }));
  const want = Math.max(5, Math.min(30, parseInt(params.count, 10) || 15));
  const news = grouped.slice(0, want);
  const warnings = [];
  if (!news.length) warnings.push(all.length ? `No news named “${topic}”. Try fewer or other words.` : 'The news feeds did not answer just now. Try again in a minute.');
  return {
    mode: 'news', query, topic, sources, searches, news, dropped,
    warnings,
    stats: { news: news.length, sites: new Set(news.map((n) => n.source)).size, seconds: Math.round((Date.now() - started) / 100) / 10 }
  };
}

module.exports = { detectNews, newsTopic, parseRss, runNewsSearch };
