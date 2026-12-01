'use strict';

// POST /api/page — open one public page.
// Body: { url, action: 'preview' | 'tables' | 'both' | 'watch', kind?, selector? }
// 'both' reads the page once and sends the preview and the tables together.

const { fetchText } = require('../lib/http');

const BOT_UA = 'WebScraperBot/1.0 (personal research tool; Node.js)';
const { isAllowed } = require('../lib/robots');
const { pagePreview, pageTables, watchValue } = require('../lib/page');
const { isPublicHttpUrl, checkAccess, readJsonBody, sendJson } = require('../lib/guard');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Use POST.' });
  if (!checkAccess(req)) return sendJson(res, 401, { error: 'Wrong or missing access key. Add it in Settings.' });
  const body = await readJsonBody(req);
  const url = String(body.url || '').trim();
  const action = ['preview', 'tables', 'both', 'watch'].includes(body.action) ? body.action : 'preview';
  if (!isPublicHttpUrl(url)) return sendJson(res, 400, { error: 'Paste a full public link, starting with https://' });
  if (!(await isAllowed(url))) return sendJson(res, 200, { url, blocked: true, error: 'This site asks bots not to read this page (robots.txt).' });
  let r = await fetchText(url, { timeoutMs: 12000 });
  // Some sites (e.g. Wikipedia) refuse a browser-looking visitor from a server but accept an honest bot name.
  if (r.blocked) { const r2 = await fetchText(url, { timeoutMs: 12000, userAgent: BOT_UA }); if (r2.ok && r2.body) r = r2; }
  if (r.error) return sendJson(res, 200, { url, error: 'Could not open the page: ' + r.error });
  if (r.blocked) return sendJson(res, 200, { url, blocked: true, error: `The site blocked automatic reading (HTTP ${r.status}).` });
  if (!r.ok || !r.body) return sendJson(res, 200, { url, error: `The site answered HTTP ${r.status}.` });
  const finalUrl = r.url || url;
  try {
    if (action === 'both') return sendJson(res, 200, { url: finalUrl, ...pagePreview(r.body, finalUrl), tables: pageTables(r.body) });
    if (action === 'tables') return sendJson(res, 200, { url: finalUrl, tables: pageTables(r.body) });
    if (action === 'watch') return sendJson(res, 200, { url: finalUrl, checked: Date.now(), ...watchValue(r.body, finalUrl, { kind: body.kind, selector: String(body.selector || '').slice(0, 300) }) });
    return sendJson(res, 200, { url: finalUrl, ...pagePreview(r.body, finalUrl) });
  } catch (e) {
    return sendJson(res, 200, { url: finalUrl, error: 'Could not read the page: ' + (e && e.message) });
  }
};
