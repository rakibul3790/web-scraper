'use strict';

// GET /api/image?url=...&name=...  — download one public picture as a file
// (a browser can't save a picture from another site with one tap otherwise).

const { isPublicHttpUrl, checkAccess, sendJson } = require('../lib/guard');

const MAX = 4 * 1024 * 1024; // Vercel answers at most about 4.5 MB
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'image/bmp': 'bmp' };

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Use GET.' });
  const u = new URL(req.url, 'http://x');
  // a download link can't send headers, so the key may also come in the link
  if (!checkAccess(req) && u.searchParams.get('key') !== process.env.ACCESS_KEY) return sendJson(res, 401, { error: 'Wrong or missing access key.' });
  const url = u.searchParams.get('url') || '';
  if (!isPublicHttpUrl(url)) return sendJson(res, 400, { error: 'Not a public picture link.' });
  let r;
  try {
    r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WebScraperBot/1.0)', Accept: 'image/*' } });
  } catch (e) { return sendJson(res, 502, { error: 'Could not open the picture: ' + e.message }); }
  if (!r.ok) return sendJson(res, 502, { error: 'The site answered HTTP ' + r.status });
  if (!isPublicHttpUrl(r.url)) return sendJson(res, 400, { error: 'Not a public picture link.' });
  const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!/^image\//.test(type) || type === 'image/svg+xml') return sendJson(res, 400, { error: 'That link is not a picture.' });
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX) return sendJson(res, 413, { error: 'The picture is too big to pass through (over 4 MB). Open it and save it from there.' });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX) return sendJson(res, 413, { error: 'The picture is too big to pass through (over 4 MB). Open it and save it from there.' });
  const base = String(u.searchParams.get('name') || 'picture').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'picture';
  res.statusCode = 200;
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="picture.${EXT[type] || 'img'}"; filename*=UTF-8''${encodeURIComponent(base)}.${EXT[type] || 'img'}`);
  res.end(buf);
};
