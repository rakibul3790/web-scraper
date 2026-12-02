'use strict';

// Name matching without AI.
// - "Mesi" finds "Messi", "Neimar" finds "Neymar" (small spelling slips)
// - Bangla and English spellings meet: "মেসি" finds "Messi"
// - accents don't matter: "Mbappe" finds "Mbappé"
// - "exact" means the name's words stand together, in order ("Lionel Messi"),
//   not scattered over the text ("Lionel Scaloni ... Messi").

const BN_CONS = {
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh',
  'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': ''
};
const BN_VOW = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': ''
};

/** Bangla letters to plain Latin letters (rough, but enough to compare names). */
function bnToLatin(s) {
  let out = '';
  for (const ch of String(s).normalize('NFC')) {
    if (BN_CONS[ch] != null) out += BN_CONS[ch];
    else if (BN_VOW[ch] != null) out += BN_VOW[ch];
    else if (/[ঀ-৿]/.test(ch)) out += '';
    else out += ch;
  }
  return out;
}

/** Lower case, no accents (only Latin accents: Bangla vowel signs are kept). */
function fold(s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().normalize('NFC');
}

function words(s) {
  return fold(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
}

/** A sound-alike key: "Messi", "Mesi", "মেসি" all become "mesi". */
function key(word) {
  let w = bnToLatin(fold(word));
  w = w.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/w/g, 'o').replace(/y/g, 'i')
    .replace(/z/g, 'j').replace(/x/g, 'ks').replace(/v/g, 'b').replace(/c(?!h)/g, 'k').replace(/th/g, 't').replace(/dh/g, 'd')
    .replace(/kh/g, 'k').replace(/gh/g, 'g').replace(/bh/g, 'b').replace(/sh/g, 's')
    .replace(/[^a-z0-9]/g, '')
    .replace(/(.)\1+/g, '$1');
  return w;
}

function editDistance(a, b, max) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Do two words name the same thing, allowing a small spelling slip? */
function sameWord(a, b) {
  const fa = fold(a), fb = fold(b);
  if (fa === fb) return true;
  const ka = key(a), kb = key(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const len = Math.min(ka.length, kb.length);
  if (len < 4) return false; // short words must match exactly ("Ali" isn't "Ari")
  return editDistance(ka, kb, len >= 7 ? 2 : 1) <= (len >= 7 ? 2 : 1);
}

/** Turn a text into words with their keys, ready for many name checks. */
function prepare(text) {
  const ws = words(text);
  return { ws, keys: ws.map(key), set: new Set(ws.map(key)) };
}

function wordAt(prep, i, nameWord, nameKey) {
  const k = prep.keys[i];
  if (k === nameKey) return true;
  return sameWord(prep.ws[i], nameWord);
}

/**
 * How a name shows up in a text.
 * Returns 'exact' (words together, in order), 'all' (every word, scattered),
 * 'some' (only some words) or 'none'.
 */
function nameMatch(text, name) {
  const prep = typeof text === 'string' ? prepare(text) : text;
  const nw = words(name);
  if (!nw.length) return 'exact';
  const nk = nw.map(key);
  const found = nw.map((w, j) => prep.set.has(nk[j]) || prep.ws.some((t) => sameWord(t, w)));
  if (!found.some(Boolean)) return 'none';
  if (!found.every(Boolean)) return 'some';
  if (nw.length === 1) return 'exact';
  for (let i = 0; i + nw.length <= prep.ws.length; i++) {
    let ok = true;
    for (let j = 0; j < nw.length && ok; j++) ok = wordAt(prep, i + j, nw[j], nk[j]);
    if (ok) return 'exact';
  }
  return 'all';
}

const MATCH_VALUE = { exact: 1, all: 0.7, some: 0.3, none: 0 };

/** Does the text pass the name filter? exact: words must stand together. */
function passesNames(text, names, exact) {
  if (!names.length) return true;
  const prep = typeof text === 'string' ? prepare(text) : text;
  return names.every((n) => {
    const m = nameMatch(prep, n);
    return exact ? m === 'exact' : (m === 'exact' || m === 'all');
  });
}

/** 0..1: how well the text carries the names. */
function nameScore(text, names) {
  if (!names.length) return 1;
  const prep = typeof text === 'string' ? prepare(text) : text;
  return names.reduce((a, n) => a + MATCH_VALUE[nameMatch(prep, n)], 0) / names.length;
}

/** 0..1: share of the given words found in the text (spelling-tolerant). */
function wordCoverage(text, list) {
  if (!list.length) return 1;
  const prep = typeof text === 'string' ? prepare(text) : text;
  let hit = 0;
  for (const w of list) {
    const k = key(w);
    if (prep.set.has(k) || (k.length >= 4 && prep.ws.some((t) => sameWord(t, w)))) hit++;
  }
  return hit / list.length;
}

const NOT_NAME = new Set(('the a an and or of in on at for to with by from is are was were be how what when where which who why ' +
  'news latest best top new full video videos youtube highlights goals goal stats skills interview today live score match vs ' +
  'i me my show find give tell list about photo photos image images biography bio age height wife net worth ' +
  'খবর ভিডিও গোল সর্বশেষ আজকের ম্যাচ হাইলাইটস সম্পর্কে কে কী কি সেরা নতুন লাইভ স্কোর ছবি বয়স').split(' '));

/**
 * Guess the name(s) in a query: runs of capitalised words ("Lionel Messi goals" → "Lionel Messi").
 * When nothing is capitalised, the query without its common words is used.
 */
function guessNames(query) {
  const q = String(query || '').replace(/["“”]/g, ' ').trim();
  if (!q) return [];
  const quoted = [...String(query).matchAll(/["“]([^"”]{2,60})["”]/g)].map((m) => m[1].trim());
  if (quoted.length) return quoted.slice(0, 3);
  const toks = q.split(/\s+/);
  const runs = [];
  let cur = [];
  for (const t of toks) {
    const w = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (w && /^\p{Lu}/u.test(w) && !NOT_NAME.has(w.toLowerCase())) cur.push(w);
    else { if (cur.length) runs.push(cur.join(' ')); cur = []; }
  }
  if (cur.length) runs.push(cur.join(' '));
  const sentenceStart = runs.length && toks[0] && runs[0].startsWith(toks[0].replace(/[^\p{L}\p{N}]/gu, ''));
  // a lone capital first word is often just the start of a sentence ("Show ..."), unless it's the only run
  const good = runs.filter((r, i) => !(i === 0 && sentenceStart && !r.includes(' ') && runs.length > 1));
  if (good.length) return good.slice(0, 3);
  const rest = words(q).filter((w) => !NOT_NAME.has(w));
  return rest.length ? [rest.slice(0, 4).join(' ')] : [];
}

module.exports = { fold, words, key, bnToLatin, sameWord, editDistance, prepare, nameMatch, passesNames, nameScore, wordCoverage, guessNames };
