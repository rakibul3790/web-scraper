'use strict';

// Ranking without AI: classic BM25 keyword scoring (the same idea search
// engines started with) plus bonuses for exact phrases, covering all the
// words, and your "must include" words. Works for English and Bangla.

const STOP = new Set((
  'a an and are as at be been being but by can could did do does doing for from had has have having he her his how i if in into is it its ' +
  'just me more most my no not of on or our out over so some such than that the their them then there these they this those through to ' +
  'too under up very was we were what when where which while who whom why will with would you your about after again all also am any ' +
  'because before below between both during each few further here himself itself let myself nor off once only other ought own same she ' +
  'should themselves until whose yours best top find show give get tell list please latest new'
).split(/\s+/));

function normalise(s) {
  return String(s || '').normalize('NFKC').toLowerCase();
}

function tokenize(s) {
  return normalise(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter((t) => t && (t.length > 1 || /\p{N}/u.test(t)));
}

function stem(t) {
  // very light English stemming so "phones" matches "phone"
  if (!/^[a-z]+$/.test(t) || t.length < 5) return t;
  return t.replace(/(ies)$/, 'y').replace(/(sses)$/, 'ss').replace(/([^s])s$/, '$1').replace(/(ing|ed)$/, '');
}

function terms(s) {
  return tokenize(s).filter((t) => !STOP.has(t)).map(stem);
}

/**
 * Score passages from many pages against the query.
 * passages: [{ text, section, pageIndex, ... }]
 * Returns the same objects with .score and .matched, sorted best first.
 */
function rankPassages(passages, query, { mustWords = [], excludeWords = [] } = {}) {
  const qTerms = [...new Set(terms(query))];
  const mustNorm = mustWords.map(normalise).filter(Boolean);
  const exclNorm = excludeWords.map(normalise).filter(Boolean);
  const phrase = normalise(query).replace(/\s+/g, ' ').trim();
  const N = passages.length || 1;

  const docs = passages.map((p) => {
    const toks = terms((p.section ? p.section + ' ' : '') + p.text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
    // words in the page title give a little context to every passage on that page
    const titleTerms = new Set(p.pageTitle ? terms(p.pageTitle) : []);
    // the page that is about exactly what you typed ("Lionel Messi" → the "Lionel Messi" article)
    const own = p.pageTitle && normalise(String(p.pageTitle).replace(/\s+[-–|].*$/, '')).replace(/\s+/g, ' ').trim() === normalise(query).replace(/\s+/g, ' ').trim();
    return { len: toks.length || 1, tf, titleTerms, own, low: normalise(p.text), lowSection: normalise(p.section || '') };
  });
  const avgLen = docs.reduce((a, d) => a + d.len, 0) / N || 1;
  const df = new Map();
  for (const t of qTerms) df.set(t, docs.reduce((a, d) => a + (d.tf.has(t) ? 1 : 0), 0));

  const k1 = 1.4, b = 0.75;
  const scored = passages.map((p, i) => {
    const d = docs[i];
    if (exclNorm.some((w) => d.low.includes(w))) return null;
    let s = 0;
    let fromTitle = 0;
    const matched = [];
    for (const t of qTerms) {
      const f = d.tf.get(t) || 0;
      const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
      if (!f) {
        if (d.titleTerms.has(t)) { fromTitle++; s += idf * 0.25; }
        continue;
      }
      matched.push(t);
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avgLen)));
    }
    let mustHits = 0;
    if (mustNorm.length) {
      mustHits = mustNorm.filter((w) => d.low.includes(w) || d.lowSection.includes(w)).length;
      if (mustHits) s += 0.8 * mustHits; // a must-include word counts even if your other words are missing
    }
    if (!qTerms.length) s += 0.1;
    if (!matched.length && !mustHits) return null; // nothing of yours in this passage
    const coverage = qTerms.length ? (matched.length + 0.5 * fromTitle) / qTerms.length : 1;
    s *= 0.4 + coverage * coverage; // reward passages that contain more of your words
    if (phrase.length > 3 && d.low.includes(phrase)) s *= 1.8; // the exact phrase
    if (mustNorm.length) s *= mustHits ? 1 + mustHits : 0.5;
    if (d.own) s *= p.section ? 1.8 : 4; // its opening paragraph most of all
    if (p.isHeading) s *= 0.6; // headings alone are less useful than the text under them
    if (p.text.length < 50) s *= 0.7;
    if ((p.text.match(/ \| /g) || []).length >= 2) s *= 0.75; // table rows: useful, but prose first
    if (isFragment(p.text)) s *= 0.35; // picture captions and labels, not sentences
    return { ...p, score: Math.round(s * 1000) / 1000, matched, coverage };
  });
  return scored.filter((x) => x && x.score > 0).sort((a, b2) => b2.score - a.score);
}

// A caption, map label or name line ("From top: … View from Helipad", "Interactive map of X"):
// short or caption-like text that is not a sentence.
const CAPTION = /^(from (top|left)|clockwise|left to right|top to bottom|interactive map|location (map|of)|map of|logo of|photo of|image of)\b/i;
function isFragment(text) {
  const t = String(text || '').trim();
  if (!t || / \| /.test(t)) return false;
  if (CAPTION.test(t)) return true;
  const words = t.split(/\s+/).length;
  return words < 9 && !/[.!?।]["')\]]*$/.test(t);
}

function sentences(text) {
  return (text.match(/[^.!?।]+[.!?।]+["')\]]*|[^.!?।]+$/g) || [text]).map((s) => s.trim()).filter((s) => s.length > 30);
}

function jaccard(a, b) {
  const A = new Set(terms(a)), B = new Set(terms(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/**
 * Extractive summary: the best sentences from the best passages,
 * without near-duplicates. Nothing is invented — every line comes from a page.
 */
function summarise(rankedPassages, query, max = 5) {
  const qTerms = new Set(terms(query));
  const cands = [];
  for (const p of rankedPassages.slice(0, 25)) {
    for (const s of sentences(p.text)) {
      const st = terms(s);
      if (!st.length) continue;
      const hit = st.filter((t) => qTerms.has(t)).length;
      const distinct = new Set(st.filter((t) => qTerms.has(t))).size;
      const score = p.score * 0.5 + distinct * 2 + hit * 0.3 - Math.max(0, s.length - 300) / 150;
      if (distinct === 0 && qTerms.size) continue;
      // a summary line must cover at least half of your words (or two of them)
      if (qTerms.size >= 2 && distinct < Math.min(2, Math.ceil(qTerms.size / 2)) && (p.coverage || 0) < 0.5) continue;
      // a table row ("2010 | Messi | Iniesta") is a weak summary line: keep it only if nothing better is found
      const row = (s.match(/ \| /g) || []).length >= 2 || isFragment(s);
      const lead = !p.section && s.length > 60 ? 1.5 : 0; // the opening paragraph of a page says what it is about
      cands.push({ text: s, score: score + lead - (row ? 100 : 0), url: p.url, pageIndex: p.pageIndex, row });
    }
  }
  cands.sort((a, b) => b.score - a.score);
  const picked = [];
  const prose = cands.filter((c) => !c.row).length;
  for (const c of cands) {
    if (c.row && prose >= 2) break;
    if (picked.some((p) => jaccard(p.text, c.text) > 0.55)) continue;
    picked.push(c);
    if (picked.length >= max) break;
  }
  return picked.map(({ row, ...c }) => c);
}

/** Score a whole page from its passages and search snippet. */
function pageScore(rankedForPage, snippetScore = 0) {
  const top = rankedForPage.slice(0, 3).map((p) => p.score);
  return Math.round(((top[0] || 0) + 0.5 * (top[1] || 0) + 0.25 * (top[2] || 0) + snippetScore) * 1000) / 1000;
}

module.exports = { rankPassages, summarise, pageScore, tokenize, terms, normalise, isFragment };
