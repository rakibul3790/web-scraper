'use strict';

// Safety checks shared by the API endpoints.

const net = require('net');

/** Refuse links to this computer or a private network (keeps the tool from being misused). */
function isPublicHttpUrl(u) {
  let url;
  try { url = new URL(u); } catch (_) { return false; }
  if (!/^https?:$/.test(url.protocol)) return false;
  const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (net.isIP(h) === 4) {
    const [a, b] = h.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
  }
  if (net.isIP(h) === 6) {
    if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:')) return false;
  }
  return true;
}

/**
 * Optional password: if the ACCESS_KEY environment variable is set (on Vercel),
 * every request must send the same key. Keeps strangers from using your scraper.
 */
function checkAccess(req) {
  const need = process.env.ACCESS_KEY;
  if (!need) return true;
  const got = (req.headers && (req.headers['x-access-key'] || req.headers['X-Access-Key'])) || '';
  return got === need;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 512 * 1024) break;
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (_) { return {}; }
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

module.exports = { isPublicHttpUrl, checkAccess, readJsonBody, sendJson };
