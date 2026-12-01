'use strict';

// One entry point: decides whether you asked for answers, videos or links,
// then applies your saved favourite and blocked sites to what comes back.

const { runScrape } = require('./scrape');
const { runVideoSearch, detectIntent } = require('./video');
const { runLinkSearch } = require('./links');

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return ''; } };
const cleanSite = (s) => String(s || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
const siteList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map(cleanSite).filter(Boolean).slice(0, 50);
const onSite = (url, sites) => { const h = hostOf(url); return !!h && sites.some((s) => h === s || h.endsWith('.' + s)); };

/** Drop blocked sites and move favourite sites to the front, keeping the order otherwise. */
function applySitePrefs(result, prefer, block) {
  if (!result || result.error || (!prefer.length && !block.length)) return result;
  const keep = (url) => !onSite(url, block);
  const favFirst = (arr, urlOf) => {
    if (!prefer.length) return arr;
    const fav = [], rest = [];
    for (const x of arr) (onSite(urlOf(x), prefer) ? fav : rest).push(x);
    return fav.concat(rest);
  };
  if (result.mode === 'videos') {
    result.videos = favFirst(result.videos.filter((v) => keep(v.url) && keep(v.foundOn || v.url)), (v) => v.foundOn || v.url);
    result.stats.videos = result.videos.length;
  } else if (result.mode === 'links') {
    result.links = favFirst(result.links.filter((l) => keep(l.url)), (l) => l.url);
    result.pages = result.pages.filter((p) => keep(p.url));
  } else {
    result.pages = favFirst((result.pages || []).filter((p) => keep(p.finalUrl || p.url)), (p) => p.finalUrl || p.url);
    result.summary = favFirst((result.summary || []).filter((s) => keep(s.url)), (s) => s.url);
    result.items = (result.items || []).filter((it) => keep(it._source));
  }
  return result;
}

async function runAny(params = {}, opts = {}) {
  const asked = ['answers', 'videos', 'links'].includes(params.mode) ? params.mode : 'auto';
  let mode = asked;
  if (mode === 'auto') {
    const intent = detectIntent(params.query);
    mode = intent.mode;
    // "links" only makes sense with a question or pages to read
    if (mode === 'links' && !String(params.query || '').trim() && !(params.urls || []).length) mode = 'answers';
  }
  let result;
  if (mode === 'videos') result = await runVideoSearch(params, opts);
  else if (mode === 'links') result = await runLinkSearch(params, opts);
  else result = { mode: 'answers', ...(await runScrape(params, opts)) };
  if (result && !result.error) result.modeChosen = asked === 'auto' ? 'auto' : 'you';
  return applySitePrefs(result, siteList(params.preferSites), siteList(params.blockSites));
}

module.exports = { runAny, applySitePrefs };
