'use strict';

// Video search without AI and without paid APIs.
//
// Say "YouTube" (or "ইউটিউব") and only YouTube videos come back.
// Otherwise it looks in several places and mixes them, so you get links from
// more than one source:
//   - YouTube (found through the web search engines, then each video page is read)
//   - Dailymotion (its free public API, no key)
//   - Wikimedia Commons (free videos, its public API, no key)
//   - other websites (pages from the web search, read for the videos inside them)
//
// YouTube's own search page is not read: YouTube's robots.txt asks bots not to.
// If you set YOUTUBE_API_KEY (a free Google key), YouTube is searched through
// Google's official API instead, which also works on Vercel.

const cheerio = require('cheerio');
const { fetchText, mapLimit } = require('./http');
const { isAllowed } = require('./robots');
const { webSearch } = require('./search');
const { parseJsonLd, hostOf, clean } = require('./extract');
const { terms } = require('./rank');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const ALL_SOURCES = ['youtube', 'dailymotion', 'commons', 'web'];
const SOURCE_NAMES = { youtube: 'YouTube', dailymotion: 'Dailymotion', commons: 'Wikimedia Commons', web: 'Other websites' };

// ---------- understanding the question ----------

const EN_VIDEO = /(?<![\p{L}\p{N}])(videos?|clips?|vlogs?|footage)(?![\p{L}\p{N}])/giu;
const EN_YT = /(?<![\p{L}\p{N}])(youtube|yt)(?![\p{L}\p{N}])/giu;
const BN_VIDEO = /ভিডিও\S*|ভিডিও|ক্লিপ\S*/g;
const BN_YT = /ইউটিউব\S*|ইউটিউব/g;
const EN_LINKS = /(?<![\p{L}\p{N}])(links?|urls?)(?![\p{L}\p{N}])/giu;
const BN_LINKS = /লিংক\S*|লিঙ্ক\S*/g;

/**
 * What does the question ask for?
 * Returns { mode: 'videos'|'links'|'answers', youtubeOnly, topic }
 */
function detectIntent(query) {
  const q = String(query || '');
  const youtube = EN_YT.test(q) || BN_YT.test(q);
  EN_YT.lastIndex = 0; BN_YT.lastIndex = 0;
  const video = EN_VIDEO.test(q) || BN_VIDEO.test(q);
  EN_VIDEO.lastIndex = 0; BN_VIDEO.lastIndex = 0;
  const links = EN_LINKS.test(q) || BN_LINKS.test(q);
  EN_LINKS.lastIndex = 0; BN_LINKS.lastIndex = 0;
  const mode = youtube || video ? 'videos' : links ? 'links' : 'answers';
  return { mode, youtubeOnly: youtube, topic: videoTopic(q) };
}

/** The topic without the "video / YouTube / find me" words. */
function videoTopic(query) {
  let t = ' ' + String(query || '') + ' ';
  t = t.replace(EN_YT, ' ').replace(BN_YT, ' ').replace(EN_VIDEO, ' ').replace(BN_VIDEO, ' ');
  // English filler words at the start or the end
  const leadEn = /^\s*(please\s+)?(find|search(\s+for)?|show|give|get|look\s+for|i\s+want|i\s+need|send)(\s+me)?(\s+(some|a|the|all))?\s+/i;
  for (let i = 0; i < 3; i++) t = t.replace(leadEn, ' ');
  t = t.replace(/\s+(on|from|in|at|of|about|for|please)\s*$/i, ' ');
  t = t.replace(/^\s*(about|on|of)\s+/i, ' ');
  // Bangla filler words
  t = t.replace(/(খুঁজে\s*(দাও|দিন|বের\s*কর[োে]?|আনো)|খুঁজো|খোঁজো|বের\s*কর[োে]?\s*দাও|দেখাও|দাও|দিন|চাই|থেকে|সম্পর্কে|নিয়ে|এর\s+উপর|উপর|কিছু|সব)/g, ' ');
  t = t.replace(/[“”"'?!।,]+/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

// ---------- recognising video links ----------

/** Same video, different link shapes → one id and one clean link. */
function videoIdOf(url) {
  let u;
  try { u = new URL(url); } catch (_) { return null; }
  const h = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let m;
  if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (u.pathname === '/watch' && v && /^[\w-]{11}$/.test(v)) return yt(v);
    if ((m = u.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{11})/))) return yt(m[2]);
  }
  if (h === 'youtu.be' && (m = u.pathname.match(/^\/([\w-]{11})/))) return yt(m[1]);
  if (h === 'vimeo.com' && (m = u.pathname.match(/^\/(?:channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{6,})/))) return { id: 'vimeo:' + m[1], source: 'Vimeo', url: 'https://vimeo.com/' + m[1] };
  if (h === 'player.vimeo.com' && (m = u.pathname.match(/^\/video\/(\d{6,})/))) return { id: 'vimeo:' + m[1], source: 'Vimeo', url: 'https://vimeo.com/' + m[1] };
  if (h === 'dailymotion.com' && (m = u.pathname.match(/^\/(?:embed\/)?video\/([a-z0-9]{5,})/i))) return dm(m[1]);
  if (h === 'geo.dailymotion.com' && (m = u.search.match(/[?&]video=([a-z0-9]{5,})/i))) return dm(m[1]);
  if (h === 'dai.ly' && (m = u.pathname.match(/^\/([a-z0-9]{5,})/i))) return dm(m[1]);
  return null;
}
function yt(id) { return { id: 'yt:' + id, source: 'YouTube', url: 'https://www.youtube.com/watch?v=' + id, ytId: id }; }
function dm(id) { return { id: 'dm:' + id, source: 'Dailymotion', url: 'https://www.dailymotion.com/video/' + id }; }

// ---------- small helpers ----------

/** "PT1H2M3S" → 3723 */
function isoDuration(s) {
  const m = String(s || '').match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (!m) return null;
  const v = (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + Math.round(+m[4] || 0);
  return v || null;
}
function firstUrl(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return firstUrl(v[0]);
  return v.url || v.contentUrl || '';
}
function nameOf(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return nameOf(v[0]);
  return v.name || '';
}
function absUrl(u, base) {
  try { return new URL(u, base).toString(); } catch (_) { return ''; }
}
const httpOnly = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

// ---------- reading videos out of a web page ----------

/** All videos a page shows: structured data, og:video, embedded players, <video> tags. */
function extractVideos(html, pageUrl) {
  const $ = cheerio.load(html);
  const out = [];
  const pageTitle = clean($('meta[property="og:title"]').attr('content')) || clean($('title').first().text());
  const add = (v) => {
    const known = videoIdOf(v.url) || videoIdOf(v.embed || '');
    const item = {
      id: known ? known.id : v.url,
      source: known ? known.source : hostOf(pageUrl),
      url: known ? known.url : v.url,
      title: clean(v.title || ''),
      thumbnail: httpOnly(v.thumbnail) || (known && known.ytId ? `https://i.ytimg.com/vi/${known.ytId}/hqdefault.jpg` : ''),
      channel: clean(v.channel || ''),
      duration: v.duration || null,
      date: v.date || null,
      foundOn: pageUrl,
      pageTitle
    };
    if (!httpOnly(item.url)) return;
    out.push(item);
  };

  for (const it of parseJsonLd($)) {
    const types = [].concat(it['@type'] || []).map(String);
    if (!types.includes('VideoObject')) continue;
    const embed = firstUrl(it.embedUrl);
    const content = firstUrl(it.contentUrl);
    add({
      url: absUrl(embed || content || firstUrl(it.url) || pageUrl, pageUrl),
      embed: absUrl(embed, pageUrl),
      title: it.name,
      thumbnail: absUrl(firstUrl(it.thumbnailUrl) || firstUrl(it.thumbnail), pageUrl),
      channel: nameOf(it.author) || nameOf(it.publisher),
      duration: isoDuration(it.duration),
      date: it.uploadDate || it.datePublished || null
    });
  }

  const meta = (p) => clean($(`meta[property="${p}"]`).first().attr('content'));
  const ogVideo = meta('og:video:secure_url') || meta('og:video:url') || meta('og:video');
  if (ogVideo) {
    add({ url: absUrl(ogVideo, pageUrl), title: meta('og:title'), thumbnail: absUrl(meta('og:image'), pageUrl), duration: parseInt(meta('video:duration'), 10) || null, date: meta('video:release_date') || null });
  }

  $('iframe[src], iframe[data-src]').each((_, el) => {
    const src = absUrl($(el).attr('src') || $(el).attr('data-src'), pageUrl);
    const known = videoIdOf(src);
    if (known) add({ url: known.url, title: $(el).attr('title') || '' });
  });

  $('video').each((_, el) => {
    const $v = $(el);
    let src = $v.attr('src') || $v.find('source[src]').first().attr('src');
    src = absUrl(src, pageUrl);
    if (!src || /^blob:/i.test(src)) return;
    add({ url: src, title: $v.attr('title') || $v.attr('aria-label') || '', thumbnail: absUrl($v.attr('poster'), pageUrl) });
  });

  // Plain links to video pages (e.g. a list of YouTube links in an article)
  $('a[href]').each((_, el) => {
    const href = absUrl($(el).attr('href'), pageUrl);
    const known = videoIdOf(href);
    if (known) add({ url: known.url, title: clean($(el).text()) });
  });

  // one entry per video; keep the one with the most details
  const best = new Map();
  for (const v of out) {
    const prev = best.get(v.id);
    const score = (x) => (x.title ? 2 : 0) + (x.thumbnail ? 1 : 0) + (x.duration ? 1 : 0) + (x.date ? 1 : 0) + (x.channel ? 1 : 0);
    if (!prev) best.set(v.id, v);
    else {
      const merged = score(v) > score(prev) ? { ...prev, ...pick(v) } : { ...v, ...pick(prev) };
      best.set(v.id, merged);
    }
  }
  return [...best.values()].slice(0, 40);
}
function pick(o) { const r = {}; for (const [k, v] of Object.entries(o)) if (v) r[k] = v; return r; }

// ---------- YouTube video page ----------

/** Read title, channel, length, date and views from a YouTube watch page. */
function parseYouTubeWatch(html, id) {
  const $ = cheerio.load(html);
  const meta = (sel) => clean($(sel).first().attr('content'));
  const rx = (re) => { const m = html.match(re); return m ? m[1] : ''; };
  const unesc = (s) => { try { return JSON.parse('"' + s + '"'); } catch (_) { return s; } };
  const title = meta('meta[property="og:title"]') || meta('meta[name="title"]') || unesc(rx(/"videoDetails":\{[^]*?"title":"((?:[^"\\]|\\.)*)"/));
  const channel = clean($('span[itemprop="author"] link[itemprop="name"]').attr('content')) || unesc(rx(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/)) || unesc(rx(/"author":"((?:[^"\\]|\\.)*)"/));
  const lengthSeconds = parseInt(rx(/"lengthSeconds":"(\d+)"/), 10) || isoDuration(meta('meta[itemprop="duration"]'));
  const date = meta('meta[itemprop="uploadDate"]') || meta('meta[itemprop="datePublished"]') || rx(/"publishDate":"([^"]+)"/) || null;
  const views = parseInt(meta('meta[itemprop="interactionCount"]') || rx(/"viewCount":"(\d+)"/), 10) || null;
  if (!title) return null;
  return {
    title,
    channel,
    duration: lengthSeconds || null,
    date,
    views,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  };
}

// ---------- the sources ----------

const LENGTHS = { short: [0, 240], medium: [240, 1200], long: [1200, Infinity] };
const SINCE_DAYS = { day: 1, week: 7, month: 31, year: 366 };

async function fromYouTubeApi(topic, o) {
  const key = process.env.YOUTUBE_API_KEY;
  const p = new URLSearchParams({ part: 'snippet', type: 'video', maxResults: String(Math.min(25, o.want)), q: topic, key, safeSearch: 'moderate' });
  if (o.length && o.length !== 'any') p.set('videoDuration', o.length);
  if (o.since && SINCE_DAYS[o.since]) p.set('publishedAfter', new Date(o.now - SINCE_DAYS[o.since] * 86400000).toISOString());
  if (o.lang && o.lang !== 'any') p.set('relevanceLanguage', o.lang);
  const r = await fetchText('https://www.googleapis.com/youtube/v3/search?' + p, { ...o.fetchOpts, timeoutMs: 10000 });
  if (!r.ok) return { items: [], note: 'YouTube API answered HTTP ' + r.status };
  let data; try { data = JSON.parse(r.body); } catch (_) { return { items: [], note: 'YouTube API: unreadable answer' }; }
  const items = (data.items || []).filter((x) => x.id && x.id.videoId).map((x) => ({
    ...yt(x.id.videoId),
    title: clean(x.snippet.title),
    channel: clean(x.snippet.channelTitle),
    date: x.snippet.publishedAt || null,
    thumbnail: `https://i.ytimg.com/vi/${x.id.videoId}/hqdefault.jpg`,
    duration: null
  }));
  if (items.length) {
    const ids = items.map((x) => x.ytId).join(',');
    const d = await fetchText(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics&id=${ids}&key=${encodeURIComponent(key)}`, { ...o.fetchOpts, timeoutMs: 8000 });
    try {
      const det = JSON.parse(d.body);
      for (const v of det.items || []) {
        const it = items.find((x) => x.ytId === v.id);
        if (!it) continue;
        it.duration = isoDuration(v.contentDetails && v.contentDetails.duration);
        it.views = parseInt(v.statistics && v.statistics.viewCount, 10) || null;
      }
    } catch (_) { /* lengths are optional */ }
  }
  return { items, note: items.length + ' from the YouTube API' };
}

async function fromYouTube(topic, o) {
  if (process.env.YOUTUBE_API_KEY) return fromYouTubeApi(topic, o);
  // 1. find YouTube links through the normal web search engines
  const [a, b] = await Promise.all([
    webSearch(topic + ' site:youtube.com', o.fetchOpts),
    webSearch(topic + ' youtube video', o.fetchOpts)
  ]);
  o.searches.push({ text: topic + ' site:youtube.com', engine: a.engine, tried: a.tried, count: a.results.length });
  o.searches.push({ text: topic + ' youtube video', engine: b.engine, tried: b.tried, count: b.results.length });
  const found = new Map();
  for (const r of [...a.results, ...b.results]) {
    const known = videoIdOf(r.url);
    if (!known || known.source !== 'YouTube' || found.has(known.id)) continue;
    found.set(known.id, { ...known, title: clean(r.title).replace(/\s*-\s*YouTube$/i, ''), snippet: r.snippet, thumbnail: `https://i.ytimg.com/vi/${known.ytId}/hqdefault.jpg` });
  }
  const list = [...found.values()].slice(0, Math.max(o.want + 4, 8));
  if (!list.length) {
    const blocked = [...a.tried, ...b.tried].every((t) => !t.status || t.status >= 400 || /ignored|blocked/.test(t.note || ''));
    return { items: [], note: blocked ? 'the search engines gave no YouTube links (they often block cloud servers)' : 'no YouTube links found' };
  }
  // 2. read each video page for length, channel and date (robots.txt allows /watch)
  await mapLimit(list, 5, async (it) => {
    if (Date.now() > o.deadline - 4000) return;
    if (!(await isAllowed(it.url, o.fetchOpts))) return;
    const r = await fetchText(it.url, { ...o.fetchOpts, timeoutMs: Math.min(8000, Math.max(2000, o.deadline - Date.now() - 2000)), headers: { Cookie: 'CONSENT=YES+1' } });
    if (!r.ok || !r.body) return;
    const info = parseYouTubeWatch(r.body, it.ytId);
    if (info) Object.assign(it, pick(info));
  });
  return { items: list, note: list.length + ' found' };
}

async function fromDailymotion(topic, o) {
  const p = new URLSearchParams({
    search: topic,
    fields: 'id,title,url,thumbnail_360_url,duration,owner.screenname,created_time,views_total',
    limit: String(Math.min(30, o.want + 4)),
    sort: 'relevance'
  });
  if (o.length && LENGTHS[o.length]) {
    const [lo, hi] = LENGTHS[o.length];
    if (lo) p.set('longer_than', String(lo / 60));
    if (hi !== Infinity) p.set('shorter_than', String(hi / 60));
  }
  if (o.since && SINCE_DAYS[o.since]) p.set('created_after', String(Math.floor((o.now - SINCE_DAYS[o.since] * 86400000) / 1000)));
  if (o.lang && o.lang !== 'any') p.set('languages', o.lang);
  const r = await fetchText('https://api.dailymotion.com/videos?' + p, { ...o.fetchOpts, userAgent: BOT_UA, timeoutMs: 9000 });
  if (r.error) return { items: [], note: r.error };
  if (!r.ok) return { items: [], note: 'answered HTTP ' + r.status };
  let data; try { data = JSON.parse(r.body); } catch (_) { return { items: [], note: 'unreadable answer' }; }
  const items = (data.list || []).filter((x) => x && x.id).map((x) => ({
    ...dm(x.id),
    title: clean(x.title),
    channel: clean(x['owner.screenname']),
    duration: x.duration || null,
    date: x.created_time ? new Date(x.created_time * 1000).toISOString() : null,
    views: x.views_total || null,
    thumbnail: httpOnly(x.thumbnail_360_url)
  }));
  return { items, note: items.length + ' found' };
}

async function fromCommons(topic, o) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrsearch: 'filetype:video ' + topic, gsrnamespace: '6',
    gsrlimit: String(Math.min(20, o.want + 4)), prop: 'imageinfo', iiprop: 'url|size|mediatype|timestamp|user', iiurlwidth: '320'
  });
  const r = await fetchText('https://commons.wikimedia.org/w/api.php?' + p, {
    ...o.fetchOpts, userAgent: BOT_UA, headers: { 'Api-User-Agent': BOT_UA }, timeoutMs: 9000
  });
  if (r.error) return { items: [], note: r.error };
  if (!r.ok) return { items: [], note: 'answered HTTP ' + r.status };
  let data; try { data = JSON.parse(r.body); } catch (_) { return { items: [], note: 'unreadable answer' }; }
  const pages = Object.values((data.query && data.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const items = pages.map((pg) => {
    const ii = (pg.imageinfo || [])[0] || {};
    if (ii.mediatype && ii.mediatype !== 'VIDEO') return null;
    const url = httpOnly(ii.descriptionurl) || 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(String(pg.title).replace(/ /g, '_'));
    return {
      id: 'commons:' + pg.pageid,
      source: 'Wikimedia Commons',
      url,
      title: clean(String(pg.title || '').replace(/^File:/, '').replace(/\.(webm|ogv|ogg|mp4|mpg|mpeg)$/i, '').replace(/_/g, ' ')),
      channel: clean(ii.user),
      duration: ii.duration ? Math.round(ii.duration) : null,
      date: ii.timestamp || null,
      thumbnail: httpOnly(ii.thumburl)
    };
  }).filter(Boolean);
  return { items, note: items.length + ' found' };
}

async function fromWebsites(topic, o) {
  const r = await webSearch(topic + ' video', o.fetchOpts);
  o.searches.push({ text: topic + ' video', engine: r.engine, tried: r.tried, count: r.results.length });
  const items = [];
  const pages = [];
  for (const res of r.results) {
    const known = videoIdOf(res.url);
    if (known) {
      // A search result that is itself a video page
      if (known.source === 'YouTube' && o.skipYouTube) continue;
      items.push({ ...known, title: clean(res.title).replace(/\s*[-|]\s*(YouTube|Vimeo|Dailymotion)$/i, ''), thumbnail: known.ytId ? `https://i.ytimg.com/vi/${known.ytId}/hqdefault.jpg` : '' });
    } else if (!/\.(pdf|zip|rar|exe|apk|docx?|xlsx?|pptx?)(\?|#|$)/i.test(res.url)) {
      pages.push(res);
    }
  }
  const toRead = pages.slice(0, o.pagesToRead || 6);
  let read = 0;
  await mapLimit(toRead, 4, async (pg) => {
    if (Date.now() > o.deadline - 5000) return;
    if (!(await isAllowed(pg.url, o.fetchOpts))) return;
    const tmo = () => Math.min(9000, Math.max(2000, o.deadline - Date.now() - 3000));
    let f = await fetchText(pg.url, { ...o.fetchOpts, timeoutMs: tmo() });
    if ((f.status === 403 || f.status === 429) && Date.now() < o.deadline - 4000) {
      const f2 = await fetchText(pg.url, { ...o.fetchOpts, timeoutMs: tmo(), userAgent: BOT_UA });
      if (f2.ok && !f2.blocked) f = f2;
    }
    if (!f.ok || !f.isText || !f.body || f.blocked) return;
    read++;
    for (const v of extractVideos(f.body, f.url || pg.url)) {
      if (o.skipYouTube && v.source === 'YouTube') continue;
      if (!v.pageTitle) v.pageTitle = pg.title;
      items.push(v);
    }
  });
  if (!r.results.length) return { items, note: 'the search engines gave no results (they often block cloud servers)' };
  return { items, note: `${items.length} found (${read} page(s) read)` };
}

// ---------- mixing the sources ----------

// Words that say what kind of video you want rather than what it is about.
const GENERIC = new Set(['travel', 'tour', 'trip', 'vlog', 'video', 'videos', 'clip', 'guide', 'best', 'top', 'new', 'latest', 'full', 'hd', '4k', 'how', 'make', 'making', 'tutorial', 'review', 'drone', 'visit', 'tips', 'ভ্রমণ', 'ভিডিও', 'ট্যুর', 'ভ্লগ', 'সেরা', 'নতুন']);
function hasAllKeys(v, keys) {
  if (!keys.length) return true;
  const all = new Set(terms([v.title, v.channel, v.snippet, v.pageTitle].filter(Boolean).join(' ')));
  return keys.every((k) => all.has(k));
}

function fitOf(v, qTerms) {
  if (!qTerms.length) return 1;
  const own = new Set(terms([v.title, v.channel, v.snippet].filter(Boolean).join(' ')));
  const page = new Set(terms(v.pageTitle || ''));
  let hit = 0;
  for (const t of qTerms) hit += own.has(t) ? 1 : page.has(t) ? 0.6 : 0;
  return hit / qTerms.length;
}

function passesFilters(v, o) {
  // returns 1 (fits), 0.5 (unknown, kept but shown later) or 0 (doesn't fit)
  let s = 1;
  if (o.length && LENGTHS[o.length]) {
    if (v.duration == null) s = Math.min(s, 0.5);
    else { const [lo, hi] = LENGTHS[o.length]; if (v.duration < lo || v.duration >= hi) return 0; }
  }
  if (o.since && SINCE_DAYS[o.since]) {
    const t = v.date ? Date.parse(v.date) : NaN;
    if (Number.isNaN(t)) s = Math.min(s, 0.5);
    else if (t < o.now - SINCE_DAYS[o.since] * 86400000) return 0;
  }
  return s;
}

/** Take turns between sources (best first in each) so you get links from more than one place. */
function mixSources(groups, want) {
  const queues = groups.filter((g) => g.length).map((g) => [...g]);
  const out = [];
  while (out.length < want && queues.some((q) => q.length)) {
    for (const q of queues) {
      if (q.length && out.length < want) out.push(q.shift());
    }
  }
  return out;
}

/**
 * params: { query, count, sources, length, since, lang, youtubeOnly }
 * opts: { fetchImpl, engines, deadlineMs, now }
 */
const { prepare, passesNames, nameScore, wordCoverage } = require('./names');
const { resolveNames, list: listOf, withNames, matchPercent } = require('./filters');

async function runVideoSearch(params = {}, opts = {}) {
  const started = Date.now();
  const now = opts.now || Date.now();
  const deadline = started + (opts.deadlineMs || 50000);
  const query = String(params.query || '').trim().slice(0, 300);
  const intent = detectIntent(query);
  const topic = intent.topic || query;
  if (!topic) return { error: 'Type what the videos should be about.' };

  const youtubeOnly = !!(params.youtubeOnly || intent.youtubeOnly);
  const auto = !params.count || params.count === 'auto';
  const want = auto ? 10 : Math.max(1, Math.min(30, parseInt(params.count, 10) || 10));
  let sources = Array.isArray(params.sources) && params.sources.length ? params.sources.filter((s) => ALL_SOURCES.includes(s)) : ALL_SOURCES;
  if (youtubeOnly) sources = ['youtube'];
  if (!sources.length) sources = ALL_SOURCES;

  const o = {
    want, now, deadline, searches: [],
    length: ['short', 'medium', 'long'].includes(params.length) ? params.length : 'any',
    since: SINCE_DAYS[params.since] ? params.since : 'any',
    lang: /^[a-z]{2}$/.test(params.lang || '') ? params.lang : 'any',
    fetchOpts: { fetchImpl: opts.fetchImpl, engines: opts.engines },
    skipYouTube: !sources.includes('youtube'),
    pagesToRead: 6
  };

  const runners = { youtube: fromYouTube, dailymotion: fromDailymotion, commons: fromCommons, web: fromWebsites };
  const pre = resolveNames(params, topic);
  const searchTopic = withNames(topic, pre.names, false);
  const results = await Promise.all(sources.map(async (s) => {
    try { return { source: s, ...(await runners[s](searchTopic, o)) }; } catch (e) { return { source: s, items: [], note: 'error: ' + e.message }; }
  }));

  const qTerms = [...new Set(terms(topic))];
  const nameFilter = resolveNames(params, topic);
  const names = nameFilter.names;
  const excl = listOf(params.excludeWords).map((w) => w.toLowerCase());
  const dropped = { name: 0, date: 0, excluded: 0 };
  const seen = new Set();
  const groups = new Map(); // shown source name → items
  for (const r of results) {
    for (const v of r.items) {
      if (!v || !v.url || seen.has(v.id)) continue;
      v.fit = Math.round(fitOf(v, qTerms) * 100) / 100;
      // Videos read out of other pages must match your words (in their title or the page title);
      // the video sites' own searches already did that matching.
      if (r.source === 'web' && v.fit === 0) continue;
      // The video's own title and description must name who you asked for.
      const own = [v.title, v.snippet].filter(Boolean).join(' ');
      if (excl.length && excl.some((w) => own.toLowerCase().includes(w))) { seen.add(v.id); dropped.excluded++; continue; }
      const prep = prepare(own + ' ' + (v.channel || ''));
      if (names.length && !passesNames(prepare(own), names, nameFilter.exact)) { seen.add(v.id); dropped.name++; continue; }
      const f = passesFilters(v, o);
      if (!f) { seen.add(v.id); if (o.since !== 'any') dropped.date++; continue; }
      seen.add(v.id);
      v.match = matchPercent(names.length ? nameScore(prep, names) : 1, wordCoverage(prep, qTerms), names.length > 0);
      v.rank = v.fit + v.match / 100 + (f < 1 ? -0.5 : 0) + (v.title ? 0 : -0.3);
      const key = v.source || SOURCE_NAMES[r.source];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(v);
    }
  }
  // Videos that name every main word of your topic are kept. When at least one
  // does, the rest ("Kumrat Valley" for "Sajek Valley") are dropped: fewer
  // results that fit beat a full list of other places.
  const keys = qTerms.filter((t) => !GENERIC.has(t));
  const all = [...groups.values()].flat();
  for (const v of all) v.strong = names.length ? true : hasAllKeys(v, keys);
  const strongCount = all.filter((v) => v.strong).length;
  for (const [k, g] of groups) {
    const kept = strongCount >= 1 ? g.filter((v) => v.strong) : g;
    for (const v of kept) if (!v.strong) v.rank -= 1;
    if (kept.length) groups.set(k, kept); else groups.delete(k);
  }
  for (const g of groups.values()) g.sort((a, b) => b.rank - a.rank);
  // sources with the best matches take the first turns
  const ordered = [...groups.values()].sort((a, b) => (b[0] ? b[0].rank : 0) - (a[0] ? a[0].rank : 0));
  const videos = mixSources(ordered, want).map(({ rank, snippet, pageTitle, ytId, strong, ...v }) => v);

  const warnings = [];
  const minimum = auto ? 4 : Math.min(want, 4);
  if (videos.length < minimum) {
    warnings.push(videos.length
      ? `Only ${videos.length} video(s) matched. Try other words${youtubeOnly ? '' : ' or turn on more sources in Advanced'}.`
      : dropped.name
        ? `No video titles ${nameFilter.exact ? 'had the exact name' : 'named'} ${names.map((n) => '“' + n + '”').join(', ')}. Check the spelling, or turn Exact off.`
        : 'No videos found. Try other words' + (youtubeOnly ? ', or search without "YouTube" to look on other sites too.' : '.'));
  }
  if (sources.includes('youtube') && !process.env.YOUTUBE_API_KEY) {
    const y = results.find((r) => r.source === 'youtube');
    if (y && !y.items.length) warnings.push('YouTube links come through the search engines, which often block cloud servers like Vercel. On your own computer (npm start) this usually works, or add a free YOUTUBE_API_KEY.');
  }

  return {
    mode: 'videos',
    query,
    topic,
    youtubeOnly,
    filters: { length: o.length, since: o.since, lang: o.lang, count: auto ? 'auto' : want },
    sources: results.map((r) => ({ name: SOURCE_NAMES[r.source], found: r.items.length, note: r.note || '' })),
    searches: o.searches,
    filter: { names, exact: nameFilter.exact, guessed: nameFilter.guessed, since: o.since, dropped },
    videos,
    warnings,
    stats: { videos: videos.length, sourcesUsed: new Set(videos.map((v) => v.source)).size, seconds: Math.round((Date.now() - started) / 100) / 10 }
  };
}

module.exports = {
  runVideoSearch,
  detectIntent,
  videoTopic,
  videoIdOf,
  extractVideos,
  parseYouTubeWatch,
  isoDuration,
  mixSources,
  ALL_SOURCES
};
