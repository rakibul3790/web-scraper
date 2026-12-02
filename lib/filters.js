'use strict';

// Shared search filters: names to keep, words to leave out, how recent.

const { guessNames, words, sameWord } = require('./names');

const SINCE_DAYS = { day: 1, week: 7, month: 31, year: 366 };
const SINCE_LABEL = { day: 'today', week: 'this week', month: 'this month', year: 'this year' };

function list(v, max = 10) {
  if (!v) return [];
  const arr = Array.isArray(v) ? v : String(v).split(/[,\n]/);
  return [...new Set(arr.map((x) => String(x).trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, max);
}

/**
 * Which names must the results be about?
 * - names you pinned (tags) always count
 * - "exact" on with no pinned names: the name guessed from your words
 */
function resolveNames(params, query) {
  let names = list(params.names, 5).filter((n) => words(n).length);
  const exact = !!params.exact;
  let guessed = false;
  if (!names.length && exact) {
    names = guessNames(query);
    guessed = names.length > 0;
  }
  return { names, exact, guessed };
}

/** "messi -barcelona -\"copa america\"" → query "messi", leave out ["barcelona", "copa america"]. */
function splitMinus(query) {
  const out = [];
  const q = String(query || '')
    .replace(/(^|\s)-(?:"([^"]{1,60})"|([\p{L}\p{N}][\p{L}\p{N}.'-]{0,40}))/gu, (m, sp, a, b) => { out.push((a || b).trim()); return sp; })
    .replace(/\s+/g, ' ').trim();
  return { query: q, minus: out };
}

/**
 * The text sent to the search engines: the pinned names written properly
 * ("mesi goals" + Lionel Messi → "Lionel Messi goals"), in quotes when exact.
 */
function withNames(query, names, exact) {
  if (!names.length) return query;
  let rest = String(query || '').split(/\s+/).filter(Boolean);
  const front = [];
  for (const n of names) {
    const nw = words(n);
    rest = rest.filter((t) => { const w = words(t)[0]; return !w || !nw.some((x) => sameWord(w, x)); });
    front.push(exact && nw.length > 1 ? '"' + n + '"' : n);
  }
  return [...front, ...rest].join(' ').replace(/""/g, '"').trim();
}

function sinceOf(v) { return SINCE_DAYS[v] ? v : 'any'; }

/** true = new enough, false = too old, null = no date known. */
function recentEnough(dateStr, since, now = Date.now()) {
  if (!SINCE_DAYS[since]) return true;
  const t = dateStr ? Date.parse(dateStr) : NaN;
  if (Number.isNaN(t)) return null;
  return t >= now - SINCE_DAYS[since] * 86400000;
}

/** The match percent shown on each result (0..100). */
function matchPercent(nameScore, coverage, hasNames) {
  const v = hasNames ? 0.65 * nameScore + 0.35 * coverage : coverage;
  return Math.max(0, Math.min(100, Math.round(v * 100)));
}

module.exports = { SINCE_DAYS, SINCE_LABEL, list, resolveNames, splitMinus, withNames, sinceOf, recentEnough, matchPercent };
