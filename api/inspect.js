'use strict';

// POST /api/inspect  — open one page and help you build a rule for its site.
// Body: { url, rule? }  → selector suggestions, automatic facts, and (if a rule
// is given) what that rule picks from the page, so you can test it.

const { fetchText } = require('../lib/http');
const { isAllowed } = require('../lib/robots');
const { suggestSelectors, applyRule, pageBlocks } = require('../lib/extract');
const { isPublicHttpUrl, checkAccess, readJsonBody, sendJson } = require('../lib/guard');
const cheerio = require('cheerio');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
  if (!checkAccess(req)) return sendJson(res, 401, { error: 'Wrong or missing access key. Add it in Settings.' });
  const body = await readJsonBody(req);
  const url = String(body.url || '').trim();
  if (!isPublicHttpUrl(url)) return sendJson(res, 400, { error: 'Paste a full public link, starting with https://' });
  if (!(await isAllowed(url))) return sendJson(res, 200, { url, blocked: true, error: 'This site asks bots not to read this page (robots.txt).' });
  let r = await fetchText(url, { timeoutMs: 12000 });
  if (r.blocked) { const r2 = await fetchText(url, { timeoutMs: 12000, userAgent: 'WebScraperBot/1.0 (personal research tool; Node.js)' }); if (r2.ok && r2.body) r = r2; }
  if (r.error) return sendJson(res, 200, { url, error: 'Could not open the page: ' + r.error });
  if (r.blocked) return sendJson(res, 200, { url, blocked: true, error: `The site blocked automatic reading (HTTP ${r.status}).` });
  if (!r.ok || !r.body) return sendJson(res, 200, { url, error: `The site answered HTTP ${r.status}.` });
  const out = { url: r.url || url, ...suggestSelectors(r.body, r.url || url) };
  if (body.blocks) out.blocks = pageBlocks(r.body, r.url || url);
  if (body.rule && typeof body.rule === 'object') out.test = applyRule(cheerio.load(r.body), body.rule, r.url || url);
  return sendJson(res, 200, out);
};
