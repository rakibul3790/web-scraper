'use strict';

// POST /api/search  — answers, videos or links.

const { toList } = require('../lib/scrape');
const { runAny } = require('../lib/run');
const { isPublicHttpUrl, checkAccess, readJsonBody, sendJson } = require('../lib/guard');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
  if (!checkAccess(req)) return sendJson(res, 401, { error: 'Wrong or missing access key. Add it in Settings.' });
  const body = await readJsonBody(req);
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
