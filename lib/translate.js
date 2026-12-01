'use strict';

// Free translation with no key: the MyMemory public service (about 5,000
// characters a day per server). The page first tries the browser's own
// built-in translator (Chrome) and only calls this when that isn't there.

const { fetchText } = require('./http');

const LANGS = new Set(['bn', 'en']);

async function translateText(text, from, to, opts = {}) {
  const t = String(text || '').trim().slice(0, 480);
  if (!t) return { error: 'Nothing to translate.' };
  if (!LANGS.has(from) || !LANGS.has(to) || from === to) return { error: 'Pick Bangla → English or English → Bangla.' };
  const url = 'https://api.mymemory.translated.net/get?' + new URLSearchParams({ q: t, langpair: from + '|' + to });
  const r = await fetchText(url, { fetchImpl: opts.fetchImpl, timeoutMs: 8000, userAgent: 'WebScraperBot/1.0 (personal research tool; Node.js)' });
  if (!r.ok) return { error: 'The translation service did not answer (HTTP ' + r.status + ').' };
  let data;
  try { data = JSON.parse(r.body); } catch (_) { return { error: 'The translation service gave an unreadable answer.' }; }
  const out = data && data.responseData && data.responseData.translatedText;
  if (!out || data.responseStatus >= 400 || /MYMEMORY WARNING|QUOTA/i.test(out)) {
    return { error: 'The free translation limit for today may be used up. Try again later, or use Chrome (it can translate on your device).' };
  }
  return { text: String(out).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'), service: 'MyMemory' };
}

module.exports = { translateText };
