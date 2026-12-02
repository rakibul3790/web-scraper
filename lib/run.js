'use strict';

// One entry point: decides whether you asked for answers, videos or links,
// then applies your saved favourite and blocked sites to what comes back.

const { runScrape } = require('./scrape');
const { runVideoSearch, detectIntent } = require('./video');
const { runLinkSearch } = require('./links');
const { splitMinus, resolveNames } = require('./filters');
const { detectEpisode, runWatchSearch, hasEpisode, resolveShow } = require('./episodes');
const { prepare, wordCoverage, bnToLatin } = require('./names');
const { terms } = require('./rank');
const { detectCompare, runCompare, profileFor } = require('./profile');
const { detectNews, runNewsSearch } = require('./news');
const { detectImages, runImageSearch } = require('./images');
const { markTrust, groupSame } = require('./trust');

const MODES = ['answers', 'videos', 'links', 'watch', 'news', 'images', 'compare'];

/** Which kind of search fits the words, when you left it on Auto. */
function autoMode(query, urls) {
  const q = String(query || '');
  if (detectCompare(q)) return 'compare';
  if (detectEpisode(q)) return 'watch';
  if (detectNews(q)) return 'news';
  const intent = detectIntent(q);
  if (intent.mode === 'videos') return 'videos';
  if (detectImages(q)) return 'images';
  if (intent.mode === 'links' && !q.trim() && !(urls || []).length) return 'answers';
  return intent.mode;
}

/** Watch pages plus videos from YouTube and Dailymotion that name the episode. */
async function runWatch(params, opts) {
  const d = detectEpisode(params.query) || { show: params.query, episode: null, season: null, kind: 'watch' };
  const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines };
  const showResolved = opts.noInfo ? null : await resolveShow(d.show, fetchOpts).catch(() => null);
  const showName = showResolved || (/[\u0980-\u09FF]/.test(d.show) ? bnToLatin(d.show) : d.show);
  const vq = d.episode != null ? `${showName}${d.season != null ? ' season ' + d.season : ''} episode ${d.episode}` : showName + (d.kind === 'movie' ? ' full movie' : '');
  const [w, v] = await Promise.all([
    runWatchSearch({ ...params, showResolved }, opts),
    runVideoSearch({ ...params, query: vq + ' video', sources: ['youtube', 'dailymotion'], count: 10, names: [], exact: false }, { ...opts, deadlineMs: 40000 }).catch(() => null)
  ]);
  if (w.error) return w;
  let videos = (v && v.videos) || [];
  // videos for another show that only share the number ("Legacy Episode 112") are not it
  const showTerms = [...new Set(terms(showName))];
  if (showTerms.length) videos = videos.filter((x) => wordCoverage(prepare((x.title || '') + ' ' + (x.channel || '')), showTerms) >= 0.5);
  if (d.episode != null) {
    const right = videos.filter((x) => hasEpisode(x.title || '', x.url, d.episode, d.season));
    videos = right.length ? right : [];
  }
  w.videos = videos.slice(0, 8);
  if (v && v.searches) w.searches.push(...v.searches);
  return w;
}

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return ''; } };
const cleanSite = (s) => String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
const siteList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map(cleanSite).filter(Boolean).slice(0, 50);
const onSite = (url, sites) => { const h = hostOf(url); return !!h && sites.some((s) => h === s || h.endsWith('.' + s)); };

/** Drop blocked sites and move favourite sites to the front, keeping the order otherwise. */
function applySitePrefs(result, prefer, block, only = []) {
  if (!result || result.error || (!prefer.length && !block.length && !only.length)) return result;
  let removed = 0;
  const keep = (url) => {
    const ok = !onSite(url, block) && (!only.length || onSite(url, only));
    if (!ok) removed++;
    return ok;
  };
  const favFirst = (arr, urlOf) => {
    if (!prefer.length) return arr;
    const fav = [], rest = [];
    for (const x of arr) (onSite(urlOf(x), prefer) ? fav : rest).push(x);
    return fav.concat(rest);
  };
  if (result.mode === 'videos') {
    result.videos = favFirst(result.videos.filter((v) => {
      const urls = [v.url, v.foundOn].filter(Boolean);
      const ok = !urls.some((u) => onSite(u, block)) && (!only.length || urls.some((u) => onSite(u, only)));
      if (!ok) removed++;
      return ok;
    }), (v) => v.foundOn || v.url);
    result.stats.videos = result.videos.length;
  } else if (result.mode === 'watch') {
    result.watch = favFirst(result.watch.filter((w) => keep(w.url)), (w) => w.url);
    result.videos = (result.videos || []).filter((v) => keep(v.url));
  } else if (result.mode === 'news') {
    result.news = favFirst(result.news.filter((n) => keep(n.url)), (n) => n.url);
  } else if (result.mode === 'images') {
    result.images = result.images.filter((i) => keep(i.page || i.full));
  } else if (result.mode === 'compare') {
    result.web = (result.web || []).filter((w) => keep(w.url));
  } else if (result.mode === 'links') {
    result.links = favFirst(result.links.filter((l) => keep(l.url)), (l) => l.url);
    result.pages = result.pages.filter((p) => keep(p.url));
  } else {
    result.pages = favFirst((result.pages || []).filter((p) => keep(p.finalUrl || p.url)), (p) => p.finalUrl || p.url);
    result.summary = favFirst((result.summary || []).filter((s) => keep(s.url)), (s) => s.url);
    result.items = (result.items || []).filter((it) => keep(it._source));
  }
  if (result.filter && result.filter.dropped) result.filter.dropped.site = (result.filter.dropped.site || 0) + removed;
  return result;
}

async function runAny(params = {}, opts = {}) {
  // "messi -barcelona" in the box: barcelona is left out
  const sp = splitMinus(params.query);
  if (sp.minus.length) {
    const ex = Array.isArray(params.excludeWords) ? params.excludeWords : String(params.excludeWords || '').split(/[,\n]/);
    params = { ...params, query: sp.query, excludeWords: [...ex.map((x) => String(x).trim()).filter(Boolean), ...sp.minus] };
  }
  const asked = MODES.includes(params.mode) ? params.mode : 'auto';
  let mode = asked === 'auto' ? autoMode(params.query, params.urls) : asked;
  if (mode === 'compare' && !detectCompare(params.query)) mode = 'answers';
  let result;
  if (mode === 'videos') result = await runVideoSearch(params, opts);
  else if (mode === 'links') result = await runLinkSearch(params, opts);
  else if (mode === 'watch') result = await runWatch(params, opts);
  else if (mode === 'news') result = await runNewsSearch(params, opts);
  else if (mode === 'images') result = await runImageSearch(params, opts);
  else if (mode === 'compare') result = await runCompare(params, opts);
  else {
    // answers, with a Wikipedia card about who or what you asked (looked up at the same time)
    const fetchOpts = { fetchImpl: opts.fetchImpl, engines: opts.engines };
    const wantCard = params.card !== false && String(params.query || '').trim() && !(params.urls || []).length;
    const names = resolveNames(params, params.query).names;
    const [a, card] = await Promise.all([runScrape(params, opts), wantCard ? profileFor(params.query, names, fetchOpts).catch(() => null) : null]);
    result = { mode: 'answers', ...a };
    if (card && !result.error) result.profile = card;
    // the same sentence from several sites is shown once, with the other sites under it
    if (result.summary) result.summary = groupSame(result.summary, (x) => x.text, (x) => x.url, 0.75);
  }
  if (result && !result.error) markTrust(result);
  if (result && !result.error) result.modeChosen = asked === 'auto' ? 'auto' : 'you';
  // "Only these sites" already limits the answer search; for videos and links it filters the results.
  const only = mode === 'answers' || mode === 'compare' ? [] : siteList(params.sites);
  return applySitePrefs(result, siteList(params.preferSites), siteList(params.blockSites), only);
}

module.exports = { runAny, applySitePrefs, autoMode };
