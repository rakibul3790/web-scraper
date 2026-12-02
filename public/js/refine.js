// Refine the last results in the same chat: "only 2025", "only videos",
// "without pinterest", "newest first", "top 5", "শুধু ইউটিউব"...
// Pure functions (no page code) so they can be tested in Node.

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const latinDigits = (s) => String(s).replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
const norm = (s) => latinDigits(String(s || '').toLowerCase()).replace(/[“”"'’!?।,]+/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();

const ONLY = /^(only|just|show only|show me only|keep only|keep|filter|শুধু|শুধুমাত্র|কেবল|শুধুই)\s+/;
const ONLY_END = /\s+(only|গুলো দেখাও|গুলোই দেখাও|দেখাও|রাখো|গুলো রাখো|শুধু)$/;
const WITHOUT = /^(without|except|no|remove|hide|drop|not)\s+(.+)$|^(.+?)\s+(বাদে|বাদ দাও|বাদ দিয়ে|ছাড়া|বাদ|বাদে দেখাও|সরাও|লুকাও)$|^(বাদ দাও|বাদে|সরাও)\s+(.+)$/;

const SORTS = [
  [/^(newest|latest|recent|most recent|new)( first| ones?)?$|^(newest|latest) first$|^sort by (date|newest)$|^নতুন(গুলো)?( আগে)?( দেখাও)?$|^সর্বশেষ$/, 'newest', 'Newest first'],
  [/^(oldest)( first| ones?)?$|^পুরনো(গুলো)?( আগে)?$|^পুরানো(গুলো)?( আগে)?$/, 'oldest', 'Oldest first'],
  [/^(shortest)( first| ones?)?$|^ছোট(গুলো)?( আগে)?$/, 'shortest', 'Shortest first'],
  [/^(longest)( first| ones?)?$|^বড়(গুলো)?( আগে)?$|^লম্বা(গুলো)?( আগে)?$/, 'longest', 'Longest first'],
  [/^(most viewed|most views|popular|most popular)( first)?$|^সবচেয়ে বেশি দেখা$|^জনপ্রিয়$/, 'views', 'Most viewed first'],
  [/^(best match|best)( first)?$|^sort by match$/, 'match', 'Best match first']
];

const KINDS = {
  videos: /^(videos?|ভিডিও|ভিডিওগুলো)$/,
  official: /^(official|official sites?|অফিসিয়াল|অফিশিয়াল)$/,
  player: /^(with (a )?player|has player|watch pages?|প্লেয়ার)$/,
  episode: /^(this episode|episode found|exact episode|এই এপিসোড|এই পর্ব)$/,
  pdf: /^(pdfs?|pdf files?|পিডিএফ)$/,
  images: /^(images?|pictures?|photos?|ছবি)$/,
  documents: /^(docs?|documents?|ডকুমেন্ট)$/,
  bangla: /^(bangla|bengali|বাংলা)( news| ones?)?$/,
  english: /^(english|ইংরেজি)( news| ones?)?$/,
  short: /^(short|short videos?|under 4 min(utes)?|ছোট ভিডিও)$/,
  long: /^(long|long videos?|over 20 min(utes)?|লম্বা ভিডিও|বড় ভিডিও)$/,
  hd: /^(hd|large|big|high res(olution)?|বড় ছবি)$/,
  known: /^(trusted|known sites?|well known sites?|বিশ্বস্ত)$/,
  youtube: /^(youtube|ইউটিউব)$/,
  dailymotion: /^(dailymotion|ডেইলিমোশন)$/,
  wikipedia: /^(wikipedia|উইকিপিডিয়া)$/
};
const KIND_LABEL = { videos: 'Only videos', official: 'Only official sites', player: 'Only pages with a player', episode: 'Only pages that name the episode', pdf: 'Only PDFs', images: 'Only pictures', documents: 'Only documents', bangla: 'Only Bangla', english: 'Only English', short: 'Only short videos', long: 'Only long videos', hd: 'Only big pictures', known: 'Only well-known sites', youtube: 'Only YouTube', dailymotion: 'Only Dailymotion', wikipedia: 'Only Wikipedia' };
const MODE_WORD = { videos: 'videos', images: 'images', news: /^(news|খবর|সংবাদ)$/, links: /^(links?|লিংক)$/ };

const SITE_RE = /^(?:from |on |site:)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/;
const YEAR_RE = /^(?:from |in |of |year )?((?:19|20)\d\d)(?: সালের| সালে| সাল| er| এর)?$/;
const TOP_RE = /^(?:top|first|প্রথম|সেরা)\s*(\d{1,2})(?:\s*(?:টা|টি|results?|ones?))?$|^(\d{1,2})\s*(?:টা|টি)$/;

/** What the message asks, or null when it reads like a new search. */
export function detectRefine(text) {
  let t = norm(text);
  if (!t || t.split(' ').length > 6) return null;
  for (const [re, sort, label] of SORTS) if (re.test(t)) return { op: 'sort', sort, label };
  let m = t.match(WITHOUT);
  if (m) {
    const what = (m[2] || m[3] || m[6] || '').trim();
    if (what && what.split(' ').length <= 3) {
      const site = what.match(SITE_RE);
      const kind = Object.keys(KINDS).find((k) => KINDS[k].test(what));
      return { op: 'drop', word: site ? site[1] : what, kind, label: 'Without ' + what };
    }
  }
  const hadOnly = ONLY.test(t) || ONLY_END.test(t);
  t = t.replace(ONLY, '').replace(ONLY_END, '').trim();
  m = t.match(TOP_RE);
  if (m) { const n = Number(m[1] || m[2]); if (n > 0) return { op: 'top', n, label: 'Top ' + n }; }
  m = t.match(YEAR_RE);
  if (m && (hadOnly || t === m[1] || /^(from|in) /.test(t))) return { op: 'year', year: m[1], label: 'Only ' + m[1] };
  if (!hadOnly) return null;
  const kind = Object.keys(KINDS).find((k) => KINDS[k].test(t));
  if (kind) return { op: 'kind', kind, label: KIND_LABEL[kind] };
  const mode = Object.keys(MODE_WORD).find((k) => (MODE_WORD[k] instanceof RegExp ? MODE_WORD[k].test(t) : false));
  if (mode) return { op: 'mode', mode, label: 'Only ' + mode };
  const site = t.match(SITE_RE);
  if (site) return { op: 'site', site: site[1], label: 'Only ' + site[1] };
  if (t && t.split(' ').length <= 3) return { op: 'word', word: t, label: 'Only “' + t + '”' };
  return null;
}

// ---------- the lists inside a result ----------
const LISTS = { answers: ['summary', 'web', 'pages'], videos: ['videos'], links: ['links'], watch: ['watch', 'videos'], news: ['news'], images: ['images'], compare: ['web'] };
const urlOf = (x) => x.url || x.finalUrl || x.full || x.page || '';
const textOf = (x) => norm([x.title, x.text, x.snippet, x.channel, x.source, x.site, x.description].filter(Boolean).join(' '));
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };
const yearOf = (x) => { const d = Date.parse(x.date || ''); return Number.isNaN(d) ? '' : String(new Date(d).getUTCFullYear()); };
const hasWord = (hay, w) => new RegExp('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'u').test(hay);
const BN = /[ঀ-৿]/;

function kindTest(kind, x, listName) {
  const u = urlOf(x), h = hostOf(u), txt = textOf(x);
  switch (kind) {
    case 'videos': return listName === 'videos' || x.type === 'video' || /youtube\.com|youtu\.be|dailymotion\.com|vimeo\.com/.test(h) || x.hasPlayer === true;
    case 'official': return x.kind === 'official' || x.trust === 'official';
    case 'player': return x.hasPlayer === true || listName === 'videos';
    case 'episode': return x.episodeFound === true || listName === 'videos';
    case 'pdf': return x.type === 'pdf' || /\.pdf($|[?#])/i.test(u);
    case 'images': return x.type === 'image' || listName === 'images' || /\.(jpe?g|png|gif|webp|avif)($|[?#])/i.test(u);
    case 'documents': return x.type === 'document' || x.type === 'pdf' || /\.(pdf|docx?|xlsx?|pptx?|odt|txt)($|[?#])/i.test(u);
    case 'bangla': return BN.test([x.title, x.text, x.snippet].join(' '));
    case 'english': return !BN.test([x.title, x.text, x.snippet].join(' '));
    case 'short': return x.duration > 0 && x.duration < 240;
    case 'long': return x.duration > 1200;
    case 'hd': return (x.width || 0) >= 1200 || (x.height || 0) >= 900;
    case 'known': return !!x.trust;
    case 'youtube': return /youtube\.com|youtu\.be/.test(h) || /youtube/i.test(x.source || '');
    case 'dailymotion': return /dailymotion\.com/.test(h) || /dailymotion/i.test(x.source || '');
    case 'wikipedia': return /wikipedia\.org|wikimedia\.org/.test(h) || /wiki/i.test(x.source || '');
    default: return hasWord(txt, kind);
  }
}

function keep(r, x, listName) {
  const u = urlOf(x), h = hostOf(u), txt = textOf(x);
  if (r.op === 'year') return yearOf(x) ? yearOf(x) === r.year : hasWord(txt, r.year) || u.includes('/' + r.year + '/') || u.includes('-' + r.year);
  if (r.op === 'site') return h === r.site || h.endsWith('.' + r.site) || h.includes(r.site);
  if (r.op === 'word') return hasWord(txt, r.word) || h.includes(r.word.replace(/\s+/g, ''));
  if (r.op === 'kind') return kindTest(r.kind, x, listName);
  if (r.op === 'drop') {
    if (r.kind) return !kindTest(r.kind, x, listName);
    const w = r.word;
    return !(h.includes(w.replace(/\s+/g, '')) || hasWord(txt, w));
  }
  return true;
}

function sortList(list, sort) {
  const by = {
    newest: (a, b) => (Date.parse(b.date || '') || 0) - (Date.parse(a.date || '') || 0),
    oldest: (a, b) => (Date.parse(a.date || '') || Infinity) - (Date.parse(b.date || '') || Infinity),
    shortest: (a, b) => (a.duration || Infinity) - (b.duration || Infinity),
    longest: (a, b) => (b.duration || 0) - (a.duration || 0),
    views: (a, b) => (b.views || 0) - (a.views || 0),
    match: (a, b) => (b.match || 0) - (a.match || 0)
  }[sort];
  return by ? list.slice().sort(by) : list;
}

/**
 * Applies a refine to a result. Returns { result, kept, total } or
 * { needSearch: mode } when it can only be done with a new search.
 */
export function applyRefine(d, r) {
  if (!d || d.error || !r) return null;
  const mode = d.mode || 'answers';
  if (r.op === 'mode') {
    if (r.mode === mode) return { result: { ...d, refined: { label: r.label, kept: count(d), total: count(d) } }, kept: count(d), total: count(d) };
    if (r.mode === 'videos' && mode === 'watch' && (d.videos || []).length) {
      const out = { ...d, watch: [] };
      return wrap(d, out, r);
    }
    if (r.mode === 'videos' && mode === 'links') return applyRefine(d, { ...r, op: 'kind', kind: 'videos' });
    if (r.mode === 'images' && mode === 'links') return applyRefine(d, { ...r, op: 'kind', kind: 'images' });
    return { needSearch: r.mode };
  }
  if (r.op === 'kind' && r.kind === 'videos' && !['videos', 'watch', 'links'].includes(mode)) return { needSearch: 'videos' };
  if (r.op === 'kind' && r.kind === 'images' && !['images', 'links'].includes(mode)) return { needSearch: 'images' };
  const names = LISTS[mode] || [];
  const out = { ...d };
  for (const name of names) {
    let list = Array.isArray(d[name]) ? d[name] : null;
    if (!list) continue;
    if (r.op === 'sort') list = sortList(list, r.sort);
    else if (r.op === 'top') list = list.slice(0, r.n);
    else list = list.filter((x) => keep(r, x, name));
    out[name] = list;
  }
  if (mode === 'answers' && r.op !== 'sort' && r.op !== 'top' && out.pages) {
    // keep the sources that still back a sentence or a kept result
    const urls = new Set([...(out.summary || []), ...(out.web || [])].map(urlOf));
    out.pages = d.pages.filter((p) => urls.has(p.url) || urls.has(p.finalUrl) || (out.pages || []).includes(p));
  }
  if (mode === 'links' && out.links) out.total = out.links.length;
  return wrap(d, out, r);
}

function count(d) {
  const names = LISTS[d.mode || 'answers'] || [];
  const main = names[0];
  return Array.isArray(d[main]) ? d[main].length + (d.mode === 'watch' ? (d.videos || []).length : 0) : 0;
}
function wrap(d, out, r) {
  const total = count(d), kept = count(out);
  out.refined = { label: r.label, kept, total };
  return { result: out, kept, total };
}
