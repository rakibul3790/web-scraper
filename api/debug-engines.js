'use strict';

// TEMPORARY: GET /api/debug-engines?q=...&e=name — shows how each free search
// engine answers this server, so the scraper can use the ones that work.
// Will be removed once the engines are settled.

const { fetchText } = require('../lib/http');
const { checkAccess, sendJson } = require('../lib/guard');

const CANDIDATES = {
  yahoo: (q) => 'https://search.yahoo.com/search?p=' + encodeURIComponent(q),
  yahoo2: (q) => 'https://search.yahoo.com/search?q=' + encodeURIComponent(q) + '&n=10',
  aol: (q) => 'https://search.aol.com/aol/search?q=' + encodeURIComponent(q),
  ask: (q) => 'https://www.ask.com/web?q=' + encodeURIComponent(q),
  brave: (q) => 'https://search.brave.com/search?q=' + encodeURIComponent(q) + '&source=web',
  startpage: (q) => 'https://www.startpage.com/do/search?q=' + encodeURIComponent(q),
  ecosia: (q) => 'https://www.ecosia.org/search?q=' + encodeURIComponent(q),
  qwant: (q) => 'https://api.qwant.com/v3/search/web?count=10&locale=en_US&q=' + encodeURIComponent(q),
  marginalia: (q) => 'https://api.marginalia.nu/public/search/' + encodeURIComponent(q) + '?count=10',
  searx: (q) => 'https://searx.be/search?format=json&q=' + encodeURIComponent(q),
  yandex: (q) => 'https://yandex.com/search/?text=' + encodeURIComponent(q),
  bingrss: (q) => 'https://www.bing.com/search?format=rss&q=' + encodeURIComponent(q),
  ddglite: (q) => 'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(q)
};

module.exports = async function handler(req, res) {
  if (!checkAccess(req)) return sendJson(res, 401, { error: 'access key' });
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams.get('q') || 'best time to visit Sajek Valley';
  const only = u.searchParams.get('e');
  const chars = Math.min(20000, parseInt(u.searchParams.get('n'), 10) || 600);
  const names = only ? only.split(',') : Object.keys(CANDIDATES);
  const out = {};
  await Promise.all(names.filter((n) => CANDIDATES[n]).map(async (n) => {
    const r = await fetchText(CANDIDATES[n](q), { timeoutMs: 8000 });
    const body = (r.body || '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/\s+/g, ' ');
    const start = Math.max(0, body.toLowerCase().indexOf(q.split(' ').pop().toLowerCase()) - 2000);
    out[n] = {
      status: r.status, error: r.error, len: (r.body || '').length,
      title: ((r.body || '').match(/<title[^>]*>([^<]*)/i) || [])[1],
      mentions: (body.match(new RegExp(q.split(' ').pop(), 'gi')) || []).length,
      sample: only ? body.slice(start, start + chars) : body.slice(0, 300)
    };
  }));
  return sendJson(res, 200, out);
};
