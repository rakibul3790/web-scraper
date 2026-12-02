'use strict';

// "Naruto Shippuden episode 112", "One Piece এপিসোড ১০৮০", "Breaking Bad s02e05",
// "Inception full movie": find the pages where you can watch it, the way a
// normal search page lists them, and check each one for the episode number
// and a video player.

const cheerio = require('cheerio');
const { fetchText, mapLimit } = require('./http');
const { isAllowed } = require('./robots');
const { webSearch } = require('./search');
const { clean, parseJsonLd } = require('./extract');
const { prepare, wordCoverage, bnToLatin, words } = require('./names');
const { terms } = require('./rank');
const { isOfficialStream, trustOf, hostOf } = require('./trust');
const { episodeInfo, archiveSearch, resolveShow } = require('./epinfo');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const BN_DIGITS = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
const toLatinDigits = (s) => String(s || '').replace(/[০-৯]/g, (d) => BN_DIGITS[d]);

const EP_WORD = '(?:episodes?|eps?|epi|episod|এপিসোড|এপিসোডের|পর্ব|পর্বের)';
const NUM_TAIL = '(?:\\s*(?:no\\.?|number|num|নাম্বার|নম্বর|নং|th|st|nd|rd))?';
const SEASON_WORD = '(?:season|s|সিজন|সিজনের)';

const FILLER = /(?<![\p{L}\p{N}])(watch|online|free|full|hd|1080p|720p|480p|english|eng|sub|subbed|dub|dubbed|subtitles?|stream(?:ing)?|download|video|link|links|where|to|can|i|me|find|show|search|please|দেখব|দেখবো|দেখতে|দেখার|চাই|লিংক|লিঙ্ক|ভিডিও|খুঁজে|দাও|দিন|অনলাইনে|অনলাইন|সার্চ|কোথায়|কোথায়)(?![\p{L}\p{N}])/giu;
const MOVIE_RE = /(?<![\p{L}\p{N}])(full\s+movie|movie|film|মুভি|সিনেমা|ছবি\s+দেখ)(?![\p{L}\p{N}])/iu;
const WATCH_RE = /(?<![\p{L}\p{N}])(watch\s+online|watch|stream(?:ing)?|dubbed|subbed|english\s+sub|eng\s+sub|অনলাইনে\s+দেখ\S*|দেখতে\s+চাই)(?![\p{L}\p{N}])/iu;

/**
 * Is this a "find me an episode / film to watch" question?
 * Returns { show, episode, season, kind: 'episode'|'movie'|'watch' } or null.
 */
function detectEpisode(query) {
  const q = toLatinDigits(query).replace(/\s+/g, ' ').trim();
  if (!q) return null;
  let episode = null, season = null, rest = q;
  const take = (re, fn) => { const m = rest.match(re); if (m) { fn(m); rest = (rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length)).trim(); return true; } return false; };
  // s02e05 / 2x05
  take(/(?<![\p{L}\p{N}])s(\d{1,2})\s*e(\d{1,4})(?![\p{L}\p{N}])/iu, (m) => { season = +m[1]; episode = +m[2]; })
    || take(/(?<![\p{L}\p{N}])(\d{1,2})x(\d{1,3})(?![\p{L}\p{N}])/iu, (m) => { season = +m[1]; episode = +m[2]; });
  if (season == null) take(new RegExp('(?<![\\p{L}\\p{N}])' + SEASON_WORD + '\\s*(\\d{1,2})(?![\\p{L}\\p{N}])', 'iu'), (m) => { season = +m[1]; })
    || take(new RegExp('(?<![\\p{L}\\p{N}])(\\d{1,2})' + NUM_TAIL + '\\s*' + SEASON_WORD + '(?![\\p{L}\\p{N}])', 'iu'), (m) => { season = +m[1]; });
  if (episode == null) take(new RegExp('(?<![\\p{L}\\p{N}])' + EP_WORD + '\\.?\\s*#?\\s*(\\d{1,4})(?![\\p{L}\\p{N}])', 'iu'), (m) => { episode = +m[1]; })
    || take(new RegExp('(?<![\\p{L}\\p{N}])(\\d{1,4})' + NUM_TAIL + '\\s*' + EP_WORD + '(?![\\p{L}\\p{N}])', 'iu'), (m) => { episode = +m[1]; });
  const movie = MOVIE_RE.test(rest);
  const watch = WATCH_RE.test(q);
  if (episode == null && !movie && !watch) return null;
  // "Naruto Shippuden 112 এপিসোড": the show name is what is left
  let show = rest.replace(MOVIE_RE, ' ').replace(FILLER, ' ').replace(/[“”"'?!।,.:;()[\]]+/g, ' ').replace(/(?<![\p{L}\p{N}])(the|of|for|in|on|a|an|এর|এ)\s*$/iu, ' ');
  show = show.replace(/\s+/g, ' ').trim();
  if (!show || show.length < 2) return null;
  return { show, episode, season, kind: episode != null ? 'episode' : movie ? 'movie' : 'watch' };
}

/** "112" appears as its own number (episode-112, ep112, Episode 112, e112) in the text or link. */
function hasEpisode(text, url, ep, season) {
  if (ep == null) return true;
  const n = String(ep);
  const hay = toLatinDigits(text + ' ' + decodeURIComponentSafe(url));
  const own = new RegExp('(?:^|[^0-9])(?:episode|ep|e|eps|epi|এপিসোড|পর্ব)?[\\s._\\-#:]*0*' + n + '(?![0-9])', 'i');
  if (!own.test(hay)) return false;
  // a bare number must sit near an episode word (not a year, price or "top 112")
  const near = new RegExp('(episode|ep|eps|epi|এপিসোড|পর্ব|\\be|x)[\\s._\\-#:]*0*' + n + '(?![0-9])', 'i');
  if (near.test(hay)) return true;
  if (season != null && new RegExp('s0*' + season + '[\\s._-]*e0*' + n + '(?![0-9])', 'i').test(hay)) return true;
  // titles like "Naruto Shippuden 112 - ..." also count
  return new RegExp('(?:^|[\\s\\-–|:])0*' + n + '(?:\\s*[\\-–|:]|\\s+(?:english|sub|dub|eng|online|full|hd))', 'i').test(hay);
}
function decodeURIComponentSafe(u) { try { return decodeURIComponent(String(u || '')); } catch (_) { return String(u || ''); } }

const INFO_SITES = /(^|\.)(wikipedia\.org|fandom\.com|myanimelist\.net|anilist\.co|imdb\.com|anidb\.net|tvmaze\.com|thetvdb\.com|themoviedb\.org|rottentomatoes\.com|anime-planet\.com|reddit\.com|quora\.com)$/i;
const SKIP = /\.(pdf|zip|rar|exe|apk|torrent)(\?|#|$)|^magnet:/i;

function kindOf(url, page) {
  const h = hostOf(url);
  if (isOfficialStream(url) && !/youtube\.com|dailymotion\.com/.test(h)) return 'official';
  if (/(^|\.)(youtube\.com|youtu\.be|dailymotion\.com|vimeo\.com)$/.test(h)) return 'video';
  if (INFO_SITES.test(h)) return 'info';
  if (page && page.hasPlayer) return 'player';
  return 'page';
}

/** Read a watch page: its picture, real title, description and whether it shows a video player. */
function readWatchPage(html, url) {
  const $ = cheerio.load(html);
  const meta = (p) => clean($(`meta[property="${p}"]`).attr('content') || $(`meta[name="${p}"]`).attr('content'));
  const title = meta('og:title') || clean($('title').first().text());
  const image = meta('og:image') || meta('twitter:image');
  const description = meta('og:description') || meta('description');
  let hasPlayer = false;
  let players = 0;
  $('iframe[src], iframe[data-src], video, embed').each((_, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src') || '';
    if (el.tagName === 'video' || /player|embed|video|stream|play|vid|watch|\.m3u8|\.mp4|mega|dood|filemoon|streamtape|vidcloud|ok\.ru|dailymotion|youtube|vimeo/i.test(src)) players++;
  });
  if (players) hasPlayer = true;
  for (const it of parseJsonLd($)) {
    const types = [].concat(it['@type'] || []).map(String);
    if (types.some((t) => /VideoObject|TVEpisode|Episode|Movie/.test(t))) hasPlayer = hasPlayer || types.includes('VideoObject');
  }
  if (!hasPlayer && $('[class*="player"], [id*="player"], [class*="video-js"], [data-player]').length) hasPlayer = true;
  // Server lists ("Server 1, Server 2") on watch pages
  const servers = $('a, button, li').filter((_, el) => /^(server|mirror|source)\s*\d|^(vidstreaming|streamsb|gogo|vidcloud|mp4upload|doodstream|filemoon|streamtape)/i.test(clean($(el).text()))).length;
  return { title, image: /^https?:\/\//.test(image) ? image : '', description: description.slice(0, 220), hasPlayer, servers };
}

function searchTexts(d) {
  const { show, episode, season, kind } = d;
  if (kind === 'episode') {
    const se = season != null ? ` season ${season}` : '';
    return [
      `${show}${se} episode ${episode}`,
      `${show}${se} episode ${episode} watch online`,
      `${show} episode ${episode} english sub`,
      ...(season != null ? [`${show} s${String(season).padStart(2, '0')}e${String(episode).padStart(2, '0')}`] : [])
    ];
  }
  if (kind === 'movie') return [`${show} full movie watch online`, `${show} movie streaming`, `${show} movie where to watch`];
  return [`${show} watch online`, `${show} streaming`, `where to watch ${show}`];
}

/**
 * params: { query, count, maxPages }
 * opts: { fetchImpl, engines, deadlineMs }
 */
async function runWatchSearch(params = {}, opts = {}) {
  const started = Date.now();
  const deadline = started + (opts.deadlineMs || 45000);
  const query = String(params.query || '').trim().slice(0, 300);
  const d = detectEpisode(query) || { show: query, episode: null, season: null, kind: 'watch' };
  const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines };
  // A Bangla name ("নারুটো শিপুডেন") is also searched in English letters, where most pages are.
  // The name as Wikipedia writes it ("নারুটো শিপুডেন" or "naruto shipuden" → "Naruto Shippuden").
  const resolved = params.showResolved !== undefined ? params.showResolved : (opts.noInfo ? null : await resolveShow(d.show, fetchOpts).catch(() => null));
  const showLatin = resolved || (/[ঀ-৿]/.test(d.show) ? bnToLatin(d.show) : d.show);
  const texts = /[ঀ-৿]/.test(d.show) ? [...searchTexts({ ...d, show: showLatin }), searchTexts(d)[0]] : searchTexts({ ...d, show: showLatin });
  const fit = showLatin + (d.episode != null ? ' ' + d.episode : '');
  const noRuns = { results: [], tried: [], engine: null };
  const infoTrace = [];
  const infoP = opts.noInfo ? Promise.resolve(null) : episodeInfo({ ...d, show: showLatin }, { ...fetchOpts, trace: infoTrace }, 10000).catch((e) => { infoTrace.push('error ' + e.message); return null; });
  const archP = opts.noArchive ? Promise.resolve([]) : archiveSearch({ ...d, show: showLatin }, fetchOpts).catch(() => []);
  const runs = await Promise.all(texts.map((t) => webSearch(t, { ...fetchOpts, fitQuery: /[ঀ-৿]/.test(t) ? undefined : fit }).catch(() => noRuns)));
  // The episode's own title (from Wikipedia) finds the pages a person would find.
  const epInfo = await infoP;
  if (epInfo && epInfo.title) {
    const extra = [`${showLatin} "${epInfo.title}"`, `${showLatin} episode ${d.episode} ${epInfo.title}`];
    const more = await Promise.all(extra.map((t) => webSearch(t, { ...fetchOpts, fitQuery: showLatin + ' ' + epInfo.title }).catch(() => noRuns)));
    texts.push(...extra);
    runs.push(...more);
  }
  const archive = await archP;
  const searches = runs.map((r, i) => ({ text: texts[i], engine: r.engine, tried: r.tried, count: r.results.length }));
  if (!opts.noArchive) searches.push({ text: fit, engine: 'Internet Archive', tried: [], count: archive.length });
  if (!opts.noInfo && d.episode != null) searches.push({ text: 'List of ' + showLatin + ' episodes', engine: 'Wikipedia', tried: infoTrace.slice(0, 10).map((n) => ({ engine: 'Wikipedia', status: /^ok/.test(n) ? 200 : 0, note: n })), count: epInfo ? 1 : 0 });
  const flat = (t) => ' ' + words(t).join(' ') + ' ';
  const titleKey = epInfo && epInfo.title ? flat(epInfo.title) : '';
  const hasTitle = (t) => titleKey.trim().length > 3 && flat(t).includes(titleKey);

  const showTerms = [...new Set(terms(showLatin))];
  const byUrl = new Map();
  runs.forEach((r, ri) => r.results.forEach((res, i) => {
    if (!res.url || SKIP.test(res.url)) return;
    const key = res.url.replace(/[?#].*$/, '').replace(/\/$/, '');
    const prev = byUrl.get(key);
    const pos = ri * 0.2 + i * 0.05; // earlier searches and higher places count a bit more
    if (prev) { prev.seen++; prev.pos = Math.min(prev.pos, pos); return; }
    byUrl.set(key, { title: res.title, url: res.url, snippet: res.snippet || '', seen: 1, pos });
  }));
  archive.forEach((a, i) => {
    const key = a.url.replace(/\/$/, '');
    if (byUrl.has(key)) return;
    byUrl.set(key, { title: a.title, url: a.url, snippet: a.snippet, image: a.image, seen: 1, pos: 0.6 + i * 0.05, archive: true });
  });

  let list = [...byUrl.values()].map((x) => {
    const own = x.title + ' ' + decodeURIComponentSafe(x.url).replace(/[\/\-_.]+/g, ' ');
    x.showMatch = Math.round(wordCoverage(prepare(own + ' ' + x.snippet), showTerms) * 100);
    // a page only about something else that names the show in passing ("Gamera", "2024 in anime")
    x.ownMatch = Math.round(wordCoverage(prepare(own), showTerms) * 100);
    x.epHit = hasEpisode(x.title + ' ' + x.snippet, x.url, d.episode, d.season) || hasTitle(x.title + ' ' + x.snippet)
      || (x.archive && d.episode != null && new RegExp('(^|\\D)0*' + d.episode + '(\\D|$)').test(x.title));
    x.kind = x.archive ? 'video' : kindOf(x.url);
    if (x.archive) x.hasPlayer = true;
    return x;
  }).filter((x) => x.showMatch >= 50 && (x.ownMatch >= 50 || x.archive || hasTitle(x.title)));

  // Read the best pages for their picture, real title and a video player.
  const toRead = list.filter((x) => x.kind !== 'official' && !x.archive).sort((a, b) => score(b, d) - score(a, d)).slice(0, Math.min(10, parseInt(params.maxPages, 10) || 8));
  let read = 0;
  await mapLimit(toRead, 5, async (x) => {
    if (Date.now() > deadline - 5000) return;
    if (!(await isAllowed(x.url, fetchOpts))) { x.note = 'robots.txt asks bots not to read it'; return; }
    const tmo = Math.min(8000, Math.max(2000, deadline - Date.now() - 3000));
    let r = await fetchText(x.url, { ...fetchOpts, timeoutMs: tmo });
    if ((r.status === 403 || r.status === 429) && Date.now() < deadline - 4000) {
      const r2 = await fetchText(x.url, { ...fetchOpts, timeoutMs: tmo, userAgent: BOT_UA });
      if (r2.ok) r = r2;
    }
    if (!r.ok || !r.isText || !r.body || r.blocked) { x.note = r.blocked ? 'the site blocked reading' : ''; return; }
    read++;
    const info = readWatchPage(r.body, r.url || x.url);
    if (info.title) x.pageTitle = info.title;
    if (info.image) x.image = info.image;
    if (info.description && !x.snippet) x.snippet = info.description;
    x.hasPlayer = info.hasPlayer || info.servers > 1;
    if (!x.epHit && d.episode != null) x.epHit = hasEpisode(info.title, r.url || x.url, d.episode, d.season) || hasTitle(info.title);
    x.kind = kindOf(x.url, x);
    x.read = true;
  });

  // With an episode number, pages for other episodes are dropped when enough pages name the right one.
  let droppedOther = 0;
  if (d.episode != null) {
    const right = list.filter((x) => x.epHit);
    if (right.length >= 2) { droppedOther = list.length - right.length - list.filter((x) => !x.epHit && x.kind === 'official').length; list = list.filter((x) => x.epHit || x.kind === 'official'); }
  }
  list.forEach((x) => { x.match = Math.round(Math.min(100, x.showMatch * 0.6 + (x.epHit ? 40 : d.episode == null ? 40 : 0))); });
  list.sort((a, b) => score(b, d) - score(a, d));
  const want = Math.max(5, Math.min(25, parseInt(params.count, 10) || 15));
  const watch = list.slice(0, want).map((x) => ({
    title: x.pageTitle || x.title, url: x.url, site: x.archive ? 'archive.org' : hostOf(x.url), snippet: x.snippet, image: x.image || '',
    kind: x.kind, hasPlayer: !!x.hasPlayer, episodeFound: d.episode == null ? null : !!x.epHit, match: x.match, trust: trustOf(x.url) || undefined, note: x.note || undefined
  }));

  const warnings = [];
  if (!runs.some((r) => r.results.length)) warnings.push('The search engines gave no results just now (they sometimes block cloud servers for a while). Try again in a minute.');
  else if (!watch.length) warnings.push(`No pages named “${d.show}”${d.episode != null ? ' episode ' + d.episode : ''}. Check the spelling.`);
  else if (d.episode != null && !watch.some((w) => w.episodeFound)) warnings.push(`None of the pages clearly named episode ${d.episode}. These are the closest pages for “${d.show}”.`);

  return {
    mode: 'watch',
    query,
    show: d.show,
    showLatin: showLatin !== d.show ? showLatin : undefined,
    episode: d.episode,
    season: d.season,
    kind: d.kind,
    episodeInfo: epInfo || undefined,
    searches,
    watch,
    dropped: droppedOther,
    warnings,
    stats: { pages: read, found: list.length, seconds: Math.round((Date.now() - started) / 100) / 10 }
  };
}

function score(x, d) {
  const kindBonus = { official: 1.2, player: 1.0, video: 0.8, page: 0.3, info: 0.1 }[x.kind] || 0;
  return (x.epHit ? 2 : d.episode == null ? 1 : 0) + x.showMatch / 100 + kindBonus + Math.min(2, x.seen) * 0.3 - x.pos * 0.4;
}

module.exports = {
  resolveShow, detectEpisode, hasEpisode, readWatchPage, runWatchSearch, toLatinDigits, searchTexts };
