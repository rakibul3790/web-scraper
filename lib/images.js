'use strict';

// Pictures from free public sources, no key: Openverse (openly licensed
// pictures from many sites), Wikimedia Commons, and the main picture of the
// best web pages for your words.

const cheerio = require('cheerio');
const { fetchText, mapLimit } = require('./http');
const { isAllowed } = require('./robots');
const { webSearch } = require('./search');
const { clean } = require('./extract');
const { terms } = require('./rank');
const { prepare, wordCoverage, bnToLatin } = require('./names');
const { hostOf } = require('./trust');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const IMG_RE = /(?<![\p{L}\p{N}])(images?|photos?|pictures?|pics?|wallpapers?|logos?|png|jpg|ছবি|ফটো|ওয়ালপেপার|লোগো|পিকচার)(?![\p{L}\p{N}])/iu;

function detectImages(query) { return IMG_RE.test(String(query || '')); }
function imageTopic(query) {
  return String(query || '').replace(new RegExp(IMG_RE.source, 'giu'), ' ')
    .replace(/(?<![\p{L}\p{N}])(hd|4k|download|free|of|find|show|me|give|এর|খুঁজে|দাও|দেখাও|চাই|ডাউনলোড)(?![\p{L}\p{N}])/giu, ' ')
    .replace(/\s+/g, ' ').trim();
}
const httpOnly = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

async function fromOpenverse(topic, o) {
  const r = await fetchText('https://api.openverse.org/v1/images/?' + new URLSearchParams({ q: topic, page_size: '20', mature: 'false' }), { ...o.fetchOpts, userAgent: BOT_UA, timeoutMs: 9000, headers: { Accept: 'application/json' } });
  if (!r.ok) return { items: [], note: r.error || 'answered HTTP ' + r.status };
  let d; try { d = JSON.parse(r.body); } catch (_) { return { items: [], note: 'unreadable answer' }; }
  const items = (d.results || []).map((x) => ({
    id: 'ov:' + x.id, title: clean(x.title), thumb: httpOnly(x.thumbnail) || httpOnly(x.url), full: httpOnly(x.url), page: httpOnly(x.foreign_landing_url) || httpOnly(x.url),
    width: x.width || null, height: x.height || null, license: [x.license && String(x.license).toUpperCase(), x.license_version].filter(Boolean).join(' '), by: clean(x.creator), source: x.source ? String(x.source).replace(/_/g, ' ') : 'Openverse'
  })).filter((x) => x.full);
  return { items, note: items.length + ' found' };
}

async function fromCommons(topic, o) {
  const p = new URLSearchParams({ action: 'query', format: 'json', generator: 'search', gsrsearch: 'filetype:bitmap ' + topic, gsrnamespace: '6', gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|size|mime|user|extmetadata', iiurlwidth: '400', iiextmetadatafilter: 'LicenseShortName' });
  const r = await fetchText('https://commons.wikimedia.org/w/api.php?' + p, { ...o.fetchOpts, userAgent: BOT_UA, headers: { 'Api-User-Agent': BOT_UA }, timeoutMs: 9000 });
  if (!r.ok) return { items: [], note: r.error || 'answered HTTP ' + r.status };
  let d; try { d = JSON.parse(r.body); } catch (_) { return { items: [], note: 'unreadable answer' }; }
  const pages = Object.values((d.query && d.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  const items = pages.map((pg) => {
    const ii = (pg.imageinfo || [])[0] || {};
    if (!/^image\//.test(ii.mime || '')) return null;
    const lic = ii.extmetadata && ii.extmetadata.LicenseShortName && ii.extmetadata.LicenseShortName.value;
    return { id: 'wc:' + pg.pageid, title: clean(String(pg.title || '').replace(/^File:/, '').replace(/\.\w{3,4}$/, '').replace(/_/g, ' ')), thumb: httpOnly(ii.thumburl), full: httpOnly(ii.url), page: httpOnly(ii.descriptionurl), width: ii.width || null, height: ii.height || null, license: clean(lic || ''), by: clean(ii.user), source: 'Wikimedia Commons' };
  }).filter((x) => x && x.full);
  return { items, note: items.length + ' found' };
}

/** The main picture of each web page (og:image and the biggest pictures in the article). */
async function fromWebPages(topic, o) {
  const r = await webSearch(topic, o.fetchOpts);
  o.searches.push({ text: topic, engine: r.engine, tried: r.tried, count: r.results.length });
  const items = [];
  await mapLimit(r.results.slice(0, 6), 4, async (res) => {
    if (Date.now() > o.deadline - 4000) return;
    if (!(await isAllowed(res.url, o.fetchOpts))) return;
    const f = await fetchText(res.url, { ...o.fetchOpts, timeoutMs: 7000 });
    if (!f.ok || !f.isText || !f.body) return;
    const $ = cheerio.load(f.body);
    const base = f.url || res.url;
    const abs = (u) => { try { return new URL(u, base).toString(); } catch (_) { return ''; } };
    const og = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content');
    const found = [];
    if (og) found.push({ src: abs(og), alt: $('meta[property="og:title"]').attr('content') || res.title });
    $('article img, main img, .content img, .entry-content img, figure img').each((_, el) => {
      const $i = $(el);
      const src = $i.attr('data-src') || $i.attr('src') || '';
      const w = parseInt($i.attr('width'), 10);
      if (!src || /^data:|\.svg|sprite|logo|icon|avatar|pixel|1x1/i.test(src) || (w && w < 200)) return;
      found.push({ src: abs(src), alt: $i.attr('alt') || '' });
    });
    found.slice(0, 3).forEach((x, i) => { if (httpOnly(x.src)) items.push({ id: 'web:' + x.src, title: clean(x.alt) || clean(res.title), thumb: x.src, full: x.src, page: base, source: hostOf(base), license: '', by: '', order: i }); });
  });
  return { items, note: items.length + ' found' };
}

async function runImageSearch(params = {}, opts = {}) {
  const started = Date.now();
  const query = String(params.query || '').trim().slice(0, 300);
  let topic = imageTopic(query) || query;
  if (!topic) return { error: 'Type what the pictures should show.' };
  const searchTopic = /[ঀ-৿]/.test(topic) ? bnToLatin(topic) : topic;
  const o = { fetchOpts: { fetchImpl: opts.fetchImpl, engines: opts.engines }, searches: [], deadline: started + (opts.deadlineMs || 40000) };
  const runners = [['Openverse', fromOpenverse, searchTopic], ['Wikimedia Commons', fromCommons, searchTopic], ['Web pages', fromWebPages, topic]];
  const res = await Promise.all(runners.map(async ([name, fn, t]) => { try { return { name, ...(await fn(t, o)) }; } catch (e) { return { name, items: [], note: 'error: ' + e.message }; } }));
  const tTerms = [...new Set(terms(searchTopic))];
  const seen = new Set();
  // The same Commons file comes from Openverse, Commons and Wikipedia pages under different links: one copy.
  const keyOf = (u) => {
    const s = String(u || '').replace(/[?#].*$/, '');
    const m = s.match(/\/\/(?:upload|thumb)\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/i);
    return m ? 'commons:' + decodeURIComponentSafe(m[1]).toLowerCase() : s;
  };
  const groups = res.map((r) => r.items.filter((x) => {
    if (/(^|\.)maps\.wikimedia\.org$/.test(hostOf(x.full)) || /\.svg(\.png)?$/i.test(String(x.full).replace(/[?#].*$/, ''))) return false;
    const k = keyOf(x.full);
    if (seen.has(k)) return false;
    seen.add(k);
    x.match = tTerms.length ? Math.round(wordCoverage(prepare(x.title + ' ' + (x.page || '')), tTerms) * 100) : 100;
    return r.name === 'Web pages' || x.match >= 50;
  }).sort((a, b) => b.match - a.match));
  // take turns between sources so you see pictures from all of them
  const want = Math.max(8, Math.min(40, parseInt(params.count, 10) || 24));
  const images = [];
  while (images.length < want && groups.some((g) => g.length)) for (const g of groups) if (g.length && images.length < want) images.push(g.shift());
  return {
    mode: 'images', query, topic,
    sources: res.map((r) => ({ name: r.name, found: r.items.length, note: r.note })),
    searches: o.searches,
    images,
    warnings: images.length ? [] : ['No pictures found. Try other words.'],
    stats: { images: images.length, seconds: Math.round((Date.now() - started) / 100) / 10 }
  };
}

function decodeURIComponentSafe(u) { try { return decodeURIComponent(u); } catch (_) { return u; } }

module.exports = { detectImages, imageTopic, runImageSearch };
