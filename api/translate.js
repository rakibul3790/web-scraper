'use strict';

// POST /api/translate { text, from: 'bn'|'en', to: 'en'|'bn' }

const { translateText } = require('../lib/translate');
const { checkAccess, readJsonBody, sendJson } = require('../lib/guard');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
  if (!checkAccess(req)) return sendJson(res, 401, { error: 'Wrong or missing access key. Add it in Settings.' });
  const body = await readJsonBody(req);
  try {
    const r = await translateText(body.text, body.from, body.to);
    return sendJson(res, r.error ? 400 : 200, r);
  } catch (e) {
    return sendJson(res, 500, { error: 'Something went wrong: ' + (e && e.message) });
  }
};
