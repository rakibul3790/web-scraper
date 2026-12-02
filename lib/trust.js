'use strict';

// Well-known sites get a small "known site" mark, and results that say the
// same thing are grouped under one. No AI: a fixed list plus word overlap.

const { terms } = require('./rank');

// Big reference, news, sport, tech, shop and streaming sites people already know.
const KNOWN = {
  reference: ['wikipedia.org', 'wikimedia.org', 'britannica.com', 'who.int', 'un.org', 'worldbank.org', 'nasa.gov', 'nih.gov', 'cdc.gov', 'mayoclinic.org', 'webmd.com', 'investopedia.com', 'merriam-webster.com', 'imdb.com', 'myanimelist.net', 'anilist.co', 'fandom.com', 'github.com', 'stackoverflow.com', 'mozilla.org', 'w3schools.com'],
  news: ['bbc.com', 'bbc.co.uk', 'reuters.com', 'apnews.com', 'aljazeera.com', 'theguardian.com', 'nytimes.com', 'cnn.com', 'bloomberg.com', 'ft.com', 'washingtonpost.com', 'npr.org', 'dw.com', 'france24.com', 'thehindu.com', 'timesofindia.indiatimes.com', 'hindustantimes.com', 'ndtv.com',
    'prothomalo.com', 'en.prothomalo.com', 'thedailystar.net', 'bdnews24.com', 'jugantor.com', 'kalerkantho.com', 'samakal.com', 'ittefaq.com.bd', 'dhakatribune.com', 'tbsnews.net', 'banglanews24.com', 'jagonews24.com', 'risingbd.com', 'bd-pratidin.com', 'somoynews.tv', 'channel24bd.tv', 'bangla.bdnews24.com', 'dhakapost.com', 'ntvbd.com', 'jamuna.tv'],
  sport: ['espn.com', 'espncricinfo.com', 'cricbuzz.com', 'skysports.com', 'goal.com', 'transfermarkt.com', 'fifa.com', 'uefa.com', 'premierleague.com', 'icc-cricket.com', 'olympics.com', 'fotmob.com', 'sofascore.com', 'flashscore.com', 'bdcrictime.com'],
  tech: ['gsmarena.com', 'theverge.com', 'techradar.com', 'cnet.com', 'engadget.com', 'tomsguide.com', 'tomshardware.com', 'androidauthority.com', '9to5mac.com', 'apple.com', 'samsung.com', 'google.com', 'microsoft.com', 'mobiledokan.com'],
  shop: ['amazon.com', 'daraz.com.bd', 'startech.com.bd', 'ryanscomputers.com', 'pickaboo.com', 'flipkart.com', 'ebay.com', 'aliexpress.com', 'walmart.com', 'rokomari.com', 'chaldal.com'],
  video: ['youtube.com', 'dailymotion.com', 'vimeo.com', 'crunchyroll.com', 'netflix.com', 'primevideo.com', 'hulu.com', 'disneyplus.com', 'hidive.com', 'tubitv.com', 'pluto.tv', 'max.com', 'tv.apple.com', 'viz.com', 'chorki.com', 'hoichoi.tv', 'bongobd.com', 'toffeelive.com', 'binge.buzz', 'iscreen.com.bd']
};
const LOOKUP = new Map();
for (const [kind, list] of Object.entries(KNOWN)) for (const d of list) LOOKUP.set(d, kind);

// Places that sell or stream shows and films with the rights to do so.
const OFFICIAL_STREAMS = new Set(['crunchyroll.com', 'netflix.com', 'primevideo.com', 'amazon.com', 'hulu.com', 'disneyplus.com', 'hidive.com', 'tubitv.com', 'pluto.tv', 'max.com', 'tv.apple.com', 'viz.com', 'youtube.com', 'chorki.com', 'hoichoi.tv', 'bongobd.com', 'toffeelive.com', 'binge.buzz', 'iscreen.com.bd', 'dailymotion.com']);

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^(www|m|mobile)\./, ''); } catch (_) { return ''; } };

function match(host, set) {
  if (!host) return null;
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join('.');
    if (set instanceof Map ? set.has(d) : set.has(d)) return d;
  }
  return null;
}

/** 'news' | 'sport' | ... or '' when the site is not on the list. Government and university sites count too. */
function trustOf(url) {
  const h = hostOf(url);
  const d = match(h, LOOKUP);
  if (d) return LOOKUP.get(d);
  if (/\.(gov|gov\.bd|gov\.uk|edu|ac\.bd|ac\.uk|edu\.bd)$/.test(h) || /\.(gov|mil)\.[a-z]{2}$/.test(h)) return 'official';
  return '';
}
const isOfficialStream = (url) => !!match(hostOf(url), OFFICIAL_STREAMS);

/** Put trust marks on everything a result holds. */
function markTrust(result) {
  if (!result || result.error) return result;
  const mark = (x, url) => { const t = trustOf(url); if (t) x.trust = t; };
  (result.pages || []).forEach((p) => mark(p, p.finalUrl || p.url));
  (result.summary || []).forEach((s) => mark(s, s.url));
  (result.videos || []).forEach((v) => mark(v, v.url));
  (result.links || []).forEach((l) => mark(l, l.url));
  (result.watch || []).forEach((w) => mark(w, w.url));
  (result.news || []).forEach((n) => { mark(n, n.url); (n.more || []).forEach((m) => mark(m, m.url)); });
  return result;
}

function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / Math.min(a.size, b.size);
}

/**
 * Lines that say the same thing are joined: the first stays, the others become
 * "also on" links under it. `textOf` gives the text to compare.
 */
function groupSame(list, textOf, urlOf, min = 0.7) {
  const out = [];
  for (const item of list) {
    const t = new Set(terms(textOf(item)));
    const host = hostOf(urlOf(item));
    const twin = t.size >= 4 && out.find((o) => o._t.size >= 4 && overlap(o._t, t) >= min);
    if (twin) {
      if (host && host !== hostOf(urlOf(twin)) && !twin.alsoOn.some((x) => hostOf(x) === host)) twin.alsoOn.push(urlOf(item));
      continue;
    }
    out.push(Object.assign(item, { _t: t, alsoOn: item.alsoOn || [] }));
  }
  return out.map((o) => { delete o._t; if (!o.alsoOn.length) delete o.alsoOn; return o; });
}

module.exports = { trustOf, isOfficialStream, markTrust, groupSame, hostOf, KNOWN };
