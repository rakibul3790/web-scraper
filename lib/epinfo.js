'use strict';

// Episode facts from Wikipedia's episode lists ("List of Naruto: Shippuden
// episodes"): the episode's own title and air date. The title makes the web
// search far more exact, the way a person would search it.
// Also: free Internet Archive search for uploaded episodes and films.

const cheerio = require('cheerio');
const { fetchText, mapLimit } = require('./http');
const { clean } = require('./extract');
const { prepare, wordCoverage, bnToLatin } = require('./names');
const { terms } = require('./rank');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const WIKI = { userAgent: BOT_UA, headers: { 'Api-User-Agent': BOT_UA } };
const API = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&';

async function wikiJson(params, fetchOpts, timeoutMs = 6000) {
  const t0 = Date.now();
  let r = await fetchText(API + params, { ...fetchOpts, ...WIKI, timeoutMs });
  // Wikipedia asks busy clients to slow down (HTTP 429): wait a moment and ask once more
  if (r.status === 429 && timeoutMs - (Date.now() - t0) > 2500) {
    await new Promise((res) => setTimeout(res, 1200));
    r = await fetchText(API + params, { ...fetchOpts, ...WIKI, timeoutMs: timeoutMs - (Date.now() - t0) });
  }
  if (fetchOpts && fetchOpts.trace) fetchOpts.trace.push((r.ok ? 'ok' : (r.error || 'HTTP ' + r.status)) + ' ' + params.slice(0, 60));
  if (!r.ok || !r.body) return null;
  try { return JSON.parse(r.body); } catch (_) { return null; }
}

const num = (s) => { const m = String(s || '').replace(/[^\d]/g, ' ').trim().match(/^\d+/); return m ? Number(m[0]) : null; };

/** Episode rows of the episode tables in a piece of Wikipedia HTML. */
function episodeRows(html) {
  const $ = cheerio.load(html);
  const rows = [];
  $('table.wikiepisodetable tr.vevent, table.wikitable tr.vevent').each((_, tr) => {
    const $tr = $(tr);
    const cells = $tr.children('th, td');
    const nums = [];
    cells.each((i, c) => { if (i < 3) { const t = clean($(c).text()); if (/^\d{1,4}[a-z]?$/i.test(t)) nums.push(Number(t.replace(/\D/g, ''))); } });
    const $sum = $tr.find('td.summary').first();
    let title = clean($sum.text());
    const q = title.match(/"([^"]{1,140})"|“([^”]{1,140})”/);
    if (q) title = q[1] || q[2];
    title = title.replace(/\s*Transcription:.*$/i, '').replace(/\[\d+\]/g, '').trim();
    let date = $tr.find('span.bday, .published').first().text().trim();
    if (!date) {
      cells.each((_, c) => { const t = clean($(c).text()); const m = t.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}|\d{1,2}\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}/); if (m && !date) date = m[0]; });
    }
    let summary = '';
    const next = $tr.next('tr.expand-child');
    if (next.length) summary = clean(next.text()).replace(/\[\d+\]/g, '').slice(0, 320);
    if (nums.length && title) rows.push({ overall: nums[0], inSeason: nums.length > 1 ? nums[1] : null, title, date, summary });
  });
  return rows;
}

function pick(rows, ep, season, sectionSeason) {
  if (season != null) {
    if (sectionSeason != null && sectionSeason !== season) return null;
    return rows.find((r) => (r.inSeason != null ? r.inSeason : r.overall) === ep) || null;
  }
  return rows.find((r) => r.overall === ep) || null;
}

// ---- the same facts from the page source (wikitext) ----
// Wikipedia limits how often a server may render pages (HTTP 429), but reading the
// source of up to 50 pages at once is one cheap call. Episode tables are written
// with the {{Episode list}} template, so the source names every field.

/** Plain text from a piece of wikitext. */
function wikiPlain(t) {
  let s = String(t || '');
  s = s.replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/\{\{\s*(?:start date|film date|dts)\s*\|\s*(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})[^}]*\}\}/gi, (_, y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  s = s.replace(/\{\{\s*(?:start date|film date|dts)\s*\|\s*(\d{4})\s*\|\s*(\d{1,2})[^}]*\}\}/gi, (_, y, m) => `${y}-${String(m).padStart(2, '0')}`);
  for (let i = 0; i < 4; i++) s = s.replace(/\{\{[^{}]*\}\}/g, (m) => { const parts = m.slice(2, -2).split('|'); return /^\s*(nihongo|lang|transl|small|nowrap)\b/i.test(parts[0]) ? (parts[1] || '') : ''; });
  s = s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\/\/\S+\s([^\]]*)\]/g, '$1');
  s = s.replace(/'{2,}/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

/** Every {{Episode list}} row in some wikitext: { overall, inSeason, title, date, summary }. */
function episodeRowsWikitext(src) {
  const rows = [];
  const parts = String(src || '').split(/\{\{\s*(?:#invoke:\s*)?(?:Japanese[ _]+)?Episode[ _]list(?:\/sublist|\s*\|\s*(?:sublist|main|list))?\s*(?=\|)/i).slice(1);
  for (const part of parts) {
    const field = (name) => {
      const m = part.match(new RegExp('\\|\\s*' + name + '\\s*=([\\s\\S]*?)(?=\\n\\s*\\||\\n\\s*\\}\\}|$)', 'i'));
      return m ? m[1].trim() : '';
    };
    const overall = num(field('EpisodeNumber'));
    const inSeason = num(field('EpisodeNumber2'));
    let title = wikiPlain(field('EnglishTitle') || field('Title') || field('RTitle') || field('RomajiTitle') || field('AltTitle'));
    title = title.replace(/^"|"$/g, '').trim();
    if (overall == null && inSeason == null) continue;
    rows.push({ overall, inSeason, title, date: wikiPlain(field('OriginalAirDate')).slice(0, 40), summary: wikiPlain(field('ShortSummary')).slice(0, 400) });
  }
  return rows;
}

// One page's source from the plain "raw" address: served from Wikipedia's cache and
// not counted like API calls, so it still works when the API says "slow down".
async function wikiRaw(title, fetchOpts, timeoutMs) {
  const r = await fetchText('https://en.wikipedia.org/w/index.php?action=raw&title=' + encodeURIComponent(title.replace(/ /g, '_')), { ...fetchOpts, ...WIKI, timeoutMs });
  if (fetchOpts && fetchOpts.trace) fetchOpts.trace.push((r.ok ? 'ok' : (r.error || 'HTTP ' + r.status)) + ' raw ' + title.slice(0, 50));
  if (!r.ok || !r.body || /^\s*</.test(r.body)) return null;
  const red = r.body.match(/^#REDIRECT\s*\[\[([^\]|#]+)/i);
  if (red) return { title: red[1].trim(), redirect: true };
  return { title, src: r.body };
}

async function wikiSources(titles, fetchOpts, timeoutMs) {
  if (titles.length === 1) {
    let one = await wikiRaw(titles[0], fetchOpts, timeoutMs).catch(() => null);
    if (one && one.redirect) one = await wikiRaw(one.title, fetchOpts, timeoutMs).catch(() => null);
    if (one && one.src) return [one];
  }
  const d = await wikiJson('action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1&titles=' + encodeURIComponent(titles.slice(0, 50).join('|')), fetchOpts, timeoutMs);
  const pages = (d && d.query && d.query.pages) || [];
  return pages.map((p) => ({ title: p.title, src: (p.revisions && p.revisions[0] && p.revisions[0].slots && p.revisions[0].slots.main && p.revisions[0].slots.main.content) || '' })).filter((p) => p.src);
}

/** The season page that holds an episode, from a list's "Series overview" source. */
function overviewPage(src, ep, season) {
  const m = String(src || '').match(/\{\{\s*Series overview[\s\S]*?\n\}\}/i);
  if (!m) return null;
  const block = m[0];
  const seasons = [];
  const re = /\|\s*link(\d+)\s*=\s*([^|\n]+)/gi;
  let x;
  while ((x = re.exec(block))) {
    const n = Number(x[1]);
    const eps = block.match(new RegExp('\\|\\s*episodes' + n + '\\s*=\\s*(\\d+)', 'i'));
    // "<includeonly>List…#Season 1</includeonly><noinclude>… season 1</noinclude>": take the season page
    const bits = x[2].split(/<\/?[a-z]+>/i).map((b) => b.replace(/\[\[|\]\]/g, '').split('#')[0].trim()).filter(Boolean);
    const link = bits.find((b) => /season|series|part|cour/i.test(b)) || bits[bits.length - 1] || '';
    seasons[n] = { link, episodes: eps ? Number(eps[1]) : null };
  }
  if (season != null) return (seasons[season] && seasons[season].link) || null;
  let start = 1;
  for (let n = 1; n < seasons.length; n++) {
    const s = seasons[n];
    if (!s || s.episodes == null) return null;
    if (ep >= start && ep < start + s.episodes) return s.link || null;
    start += s.episodes;
  }
  return null;
}

async function episodeInfoWikitext(d, page, fetchOpts, left) {
  const pageUrl = (t) => 'https://en.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_'));
  const first = await wikiSources([page], fetchOpts, Math.min(6000, left()));
  if (!first.length) return null;
  const tryRows = (src, sectionSeason) => pick(episodeRowsWikitext(src), d.episode, d.season, sectionSeason);
  let r = tryRows(first[0].src, null);
  if (r && r.title) return { ...r, list: page, url: pageUrl(first[0].title) };
  // Season pages: "{{main|Naruto: Shippuden season 5}}" or links named "… season 5"
  const linked = new Set();
  const re = /\{\{\s*(?:(?:main|further|see also)\s*\||:)([^}|]+)|\[\[([^\]|#]*(?:season|series|cour|part)\s*\d+[^\]|#]*)/gi;
  let m;
  while ((m = re.exec(first[0].src))) { const t = (m[1] || m[2] || '').split('{{')[0].trim(); if (t && /\d/.test(t)) linked.add(t); }
  let list = [...linked].filter((t) => d.season == null || new RegExp('(season|series)\\s*' + d.season + '\\b', 'i').test(t) || !/(season|series)\s*\d+/i.test(t));
  // The "Series overview" table says how many episodes each season has, so the
  // right season page can be read alone: "| link5 = … season 5 | episodes5 = 24".
  let ov = overviewPage(first[0].src, d.episode, d.season);
  if (ov && (ov === page || ov === first[0].title || !/season|series|part|cour/i.test(ov))) ov = null;
  if (ov) list = [ov, ...list.filter((t) => t !== ov)];
  if (!list.length || left() < 1500) return { miss: true };
  for (let i = 0; i < list.length && i < 30 && left() > 1500; i += (i === 0 && ov ? 1 : 6)) {
    const batch = i === 0 && ov ? [ov] : list.slice(i, i + 6);
    const pages = [];
    for (const t of batch) { if (left() < 1500) break; const got = await wikiSources([t], fetchOpts, Math.min(5000, left())); pages.push(...got); const hit = got.find((p) => tryRows(p.src, null)); if (hit) break; }
    for (const p of pages) {
      const sm = p.title.match(/(?:season|series)\s*(\d+)/i);
      r = tryRows(p.src, sm ? Number(sm[1]) : null);
      if (r && r.title) return { ...r, list: page, url: pageUrl(p.title) };
    }
    if (i === 0 && ov) i = 1 - 6; // then the rest, six at a time (starting after the overview page)
  }
  return { miss: true };
}

/**
 * { title, date, summary, list, url } for an episode, or null.
 * d: { show, episode, season }
 */
async function episodeInfo(d, fetchOpts = {}, ms = 9000) {
  if (!d || d.episode == null || !d.show) return null;
  const started = Date.now();
  const left = () => ms - (Date.now() - started);
  const showTerms = [...new Set(terms(d.show))];
  // First read the list page by its usual name ("List of Naruto Shippuden episodes"; Wikipedia
  // follows the redirect). This read is not rate-limited like the search API, so it still
  // works when Wikipedia's search says "too many requests".
  const guess = 'List of ' + String(d.show).trim().replace(/(^|\s)([a-z])/g, (m, sp, c) => sp + c.toUpperCase()) + ' episodes';
  const fromGuess = await episodeInfoWikitext(d, guess, fetchOpts, left).catch(() => null);
  if (fromGuess && !fromGuess.miss) return fromGuess;
  if (left() < 2500) return null;
  const s = await wikiJson('action=query&list=search&srlimit=6&srsearch=' + encodeURIComponent(`List of ${d.show} episodes`), fetchOpts, Math.min(5000, left()));
  const hits = ((s && s.query && s.query.search) || []).map((x) => x.title)
    .filter((t) => /^List of .*episodes/i.test(t) && wordCoverage(prepare(t), showTerms) >= 0.99);
  // the exact series first ("Naruto: Shippuden" over "Naruto")
  hits.sort((a, b) => a.length - b.length);
  for (const page of hits.slice(0, 2)) {
    if (left() < 1500) break;
    const fromSource = await episodeInfoWikitext(d, page, fetchOpts, left).catch(() => null);
    if (fromSource && !fromSource.miss) return fromSource;
    if (fromSource) continue; // the page was read and the episode isn't on it
    if (left() < 2500) break;
    const sec = await wikiJson('action=parse&prop=sections&redirects=1&page=' + encodeURIComponent(page), fetchOpts, Math.min(5000, left()));
    const sections = ((sec && sec.parse && sec.parse.sections) || []).filter((x) => /season|series|episodes|\(\d{4}/i.test(x.line) && !/overview|home media|release|references|notes|see also|external/i.test(x.line));
    const pageUrl = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(page.replace(/ /g, '_'));
    // Some lists keep every table on the page; some send each season to its own page.
    const list = sections.length ? sections : [{ index: 0, line: '' }];
    let found = null;
    await mapLimit(list.slice(0, 40), 2, async (x) => {
      if (found || left() < 1200) return;
      const p = await wikiJson('action=parse&prop=text&redirects=1&page=' + encodeURIComponent(page) + '&section=' + x.index, fetchOpts, Math.min(5000, left()));
      const html = (p && p.parse && p.parse.text) || '';
      if (!html) return;
      const sm = String(x.line).match(/season\s+(\d+)|series\s+(\d+)/i);
      const sectionSeason = sm ? Number(sm[1] || sm[2]) : null;
      let rows = episodeRows(html);
      let url = pageUrl + (x.anchor ? '#' + x.anchor : '');
      if (!rows.length) {
        // "Main article: Naruto: Shippuden season 6" → read that page
        const $ = cheerio.load(html);
        const main = $('.hatnote a[href^="/wiki/"], .mainarticle a[href^="/wiki/"]').first().attr('href');
        if (main && left() > 1500 && (d.season == null || sectionSeason == null || sectionSeason === d.season)) {
          const t = decodeURIComponent(main.replace('/wiki/', '')).replace(/#.*$/, '');
          const p2 = await wikiJson('action=parse&prop=text&redirects=1&page=' + encodeURIComponent(t), fetchOpts, Math.min(5000, left()));
          rows = episodeRows((p2 && p2.parse && p2.parse.text) || '');
          url = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_'));
        }
      }
      const r = pick(rows, d.episode, d.season, sectionSeason);
      if (r && !found) found = { ...r, list: page, url };
    });
    if (found) return found;
  }
  return null;
}

/** Uploaded videos on the Internet Archive whose title has the show and the number. */
async function archiveSearch(d, fetchOpts = {}, timeoutMs = 7000) {
  const words = [...new Set(terms(d.show))].slice(0, 5);
  if (!words.length) return [];
  const parts = words.map((w) => `title:(${w})`);
  if (d.episode != null) parts.push(`title:(${d.episode})`);
  const q = parts.join(' AND ') + ' AND mediatype:(movies)';
  const url = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q) + '&fl[]=identifier&fl[]=title&fl[]=description&fl[]=year&rows=12&output=json';
  const r = await fetchText(url, { ...fetchOpts, userAgent: BOT_UA, timeoutMs });
  if (!r.ok || !r.body) return [];
  let docs = [];
  try { docs = JSON.parse(r.body).response.docs || []; } catch (_) { return []; }
  return docs.map((x) => ({
    title: clean(Array.isArray(x.title) ? x.title[0] : x.title),
    url: 'https://archive.org/details/' + encodeURIComponent(x.identifier),
    snippet: clean(Array.isArray(x.description) ? x.description[0] : x.description || '').replace(/<[^>]+>/g, ' ').slice(0, 200),
    image: 'https://archive.org/services/img/' + encodeURIComponent(x.identifier),
    source: 'Internet Archive'
  })).filter((x) => x.title);
}

/**
 * The show's name as Wikipedia writes it in English.
 * "নারুটো শিপুডেন" → "Naruto Shippuden" (through the Bangla Wikipedia page's English link),
 * "naruto shipuden" → "Naruto Shippuden" (Wikipedia's spelling suggestion).
 * Returns null when nothing sure was found.
 */
async function resolveShow(show, fetchOpts = {}, timeoutMs = 5000, fromBangla = false) {
  const tidy = (t) => String(t || '').replace(/^list of\s+/i, '').replace(/\s+(episodes|characters|chapters|seasons)$/i, '').replace(/\s+season\s+\d+$/i, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/[:–—-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const q = String(show || '').trim();
  if (!q) return null;
  try {
    if (/[ঀ-৿]/.test(q)) {
      const bnApi = 'https://bn.wikipedia.org/w/api.php?format=json&formatversion=2&';
      const r = await fetchText(bnApi + 'action=query&list=search&srlimit=3&srsearch=' + encodeURIComponent(q), { ...fetchOpts, ...WIKI, timeoutMs });
      const hits = r.ok ? ((JSON.parse(r.body).query || {}).search || []) : [];
      for (const h of hits.slice(0, 2)) {
        const r2 = await fetchText(bnApi + 'action=query&prop=langlinks&lllang=en&titles=' + encodeURIComponent(h.title), { ...fetchOpts, ...WIKI, timeoutMs });
        const pages = r2.ok ? ((JSON.parse(r2.body).query || {}).pages || []) : [];
        const ll = pages[0] && pages[0].langlinks && pages[0].langlinks[0];
        if (ll && ll.title) return tidy(ll.title);
      }
      // no Bangla page: try the name in English letters on English Wikipedia
      return resolveShow(bnToLatin(q), fetchOpts, timeoutMs, true);
    }
    const d = await wikiJson('action=query&list=search&srlimit=3&srinfo=suggestion&srsearch=' + encodeURIComponent(q), fetchOpts, timeoutMs);
    const sug = d && d.query && d.query.searchinfo && d.query.searchinfo.suggestion;
    if (!sug) {
      // spelt the way Wikipedia spells it already, unless it came from Bangla letters ("shipuden")
      if (!fromBangla) return null;
      const top = d && d.query && (d.query.search || [])[0];
      const want = [...new Set(terms(q))];
      return top && want.length && wordCoverage(prepare(top.title), want) >= 0.99 ? tidy(top.title) : null;
    }
    const d2 = await wikiJson('action=query&list=search&srlimit=3&srsearch=' + encodeURIComponent(sug), fetchOpts, timeoutMs);
    const top = d2 && d2.query && (d2.query.search || [])[0];
    const want = [...new Set(terms(sug))];
    if (top && want.length && wordCoverage(prepare(top.title), want) >= 0.6) return tidy(top.title);
    return tidy(sug);
  } catch (_) {
    return null;
  }
}

module.exports = { episodeInfo, episodeRows, episodeRowsWikitext, overviewPage, wikiPlain, archiveSearch, resolveShow };
