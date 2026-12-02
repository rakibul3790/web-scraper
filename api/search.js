'use strict';

// POST /api/search  — answers, videos, links, watch pages, news, pictures or a comparison.
// GET  /api/search?q=...&mode=...  — the same, for a quick look in the browser.

const { toList } = require('../lib/scrape');
const { runAny } = require('../lib/run');
const { isPublicHttpUrl, checkAccess, readJsonBody, sendJson } = require('../lib/guard');

function fromQueryString(req) {
  const u = new URL(req.url, 'http://x');
  const g = (k) => u.searchParams.get(k) || undefined;
  return { query: g('q') || g('query') || '', mode: g('mode'), count: g('count'), since: g('since'), maxPages: g('pages'), names: toList(g('names')), exact: g('exact') === '1', sites: toList(g('sites')) };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') return sendJson(res, 405, { error: 'Use POST or GET.' });
  if (!checkAccess(req)) return sendJson(res, 401, { error: 'Wrong or missing access key. Add it in Settings.' });
  const body = req.method === 'GET' ? fromQueryString(req) : await readJsonBody(req);
  const urls = toList(body.urls);
  const bad = urls.filter((u) => !isPublicHttpUrl(u));
  if (bad.length) return sendJson(res, 400, { error: 'These links are not public web addresses: ' + bad.join(', ') });
  try {
    const result = await runAny(body);
    if (result.error) return sendJson(res, 400, result);
    return sendJson(res, 200, result);
  } catch (e) {
    return sendJson(res, 500, { error: 'Something went wrong: ' + (e && e.message) });
  }
};
