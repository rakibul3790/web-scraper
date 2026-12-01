'use strict';

// robots.txt checking. Pages that a site asks bots not to read are skipped.

const robotsParser = require('robots-parser');
const { fetchText, BOT_TOKEN } = require('./http');

const cache = new Map(); // origin -> Promise<robots|null>

function getRobots(origin, opts) {
  if (cache.has(origin)) return cache.get(origin);
  const robotsUrl = origin + '/robots.txt';
  const p = fetchText(robotsUrl, { ...opts, timeoutMs: 4000 }).then((r) => {
    // No robots.txt (404 etc.) means everything is allowed.
    if (!r.ok || !r.body || r.status >= 400) return null;
    return robotsParser(robotsUrl, r.body);
  });
  cache.set(origin, p);
  // keep the cache small on long-running servers
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return p;
}

/** true if robots.txt allows us (our bot token, then "*") to read this URL */
async function isAllowed(url, opts = {}) {
  if (opts.ignoreRobots) return true;
  let origin;
  try { origin = new URL(url).origin; } catch (_) { return false; }
  const robots = await getRobots(origin, opts);
  if (!robots) return true;
  const allowed = robots.isAllowed(url, BOT_TOKEN);
  return allowed === undefined ? true : allowed;
}

function clearRobotsCache() { cache.clear(); }

module.exports = { isAllowed, clearRobotsCache };
