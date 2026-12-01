'use strict';

// Small HTTP helper: timeouts, size limits, sensible headers and
// detection of "blocked" responses (captcha / bot walls).

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const BOT_TOKEN = 'WebScraperBot';

const MAX_BYTES = 2.5 * 1024 * 1024; // never read more than ~2.5 MB of one page

const BLOCK_PATTERNS = [
  /<title>\s*just a moment/i,
  /attention required!?\s*\|\s*cloudflare/i,
  /cf-challenge|challenge-platform/i,
  /are you a robot|verify you are human|unusual traffic/i,
  /captcha/i,
  /access denied/i,
  /anomaly-modal|anomaly\.js/i
];

function looksBlocked(status, body) {
  if ([401, 403, 429, 503].includes(status)) return true;
  if (!body) return false;
  const head = body.slice(0, 20000);
  // Only treat captcha words as a block when the page is tiny (real articles may mention "captcha").
  if (head.length < 15000) return BLOCK_PATTERNS.some((re) => re.test(head));
  return /<title>\s*just a moment|attention required!?\s*\|\s*cloudflare/i.test(head);
}

async function readLimited(res) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text();
    return t.slice(0, MAX_BYTES);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    chunks.push(value);
    if (total >= MAX_BYTES) {
      try { await reader.cancel(); } catch (_) { /* ignore */ }
      break;
    }
  }
  const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return buf.toString('utf8');
}

/**
 * Fetch a URL as text.
 * Returns { ok, status, url, contentType, body, blocked, error }
 */
async function fetchText(url, opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const timeoutMs = opts.timeoutMs || 9000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: opts.method || 'GET',
      body: opts.body,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': opts.userAgent || BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
        'Accept-Language': opts.lang || 'en-US,en;q=0.9',
        ...(opts.headers || {})
      }
    });
    const contentType = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    const isText = !contentType || /text\/|html|xml|json/i.test(contentType);
    const body = isText ? await readLimited(res) : '';
    return {
      ok: res.ok,
      status: res.status,
      url: res.url || url,
      contentType,
      body,
      isText,
      blocked: looksBlocked(res.status, body)
    };
  } catch (err) {
    const msg = err && err.name === 'AbortError' ? 'Timed out' : (err && err.message) || String(err);
    return { ok: false, status: 0, url, contentType: '', body: '', isText: false, blocked: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

/** Run async tasks with a concurrency limit. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return out;
}

module.exports = { fetchText, mapLimit, looksBlocked, BROWSER_UA, BOT_TOKEN };
