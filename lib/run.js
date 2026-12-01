'use strict';

// One entry point: decides whether you asked for answers, videos or links.

const { runScrape } = require('./scrape');
const { runVideoSearch, detectIntent } = require('./video');
const { runLinkSearch } = require('./links');

async function runAny(params = {}, opts = {}) {
  const asked = ['answers', 'videos', 'links'].includes(params.mode) ? params.mode : 'auto';
  let mode = asked;
  if (mode === 'auto') {
    const intent = detectIntent(params.query);
    mode = intent.mode;
    // "links" only makes sense with a question or pages to read
    if (mode === 'links' && !String(params.query || '').trim() && !(params.urls || []).length) mode = 'answers';
  }
  let result;
  if (mode === 'videos') result = await runVideoSearch(params, opts);
  else if (mode === 'links') result = await runLinkSearch(params, opts);
  else result = { mode: 'answers', ...(await runScrape(params, opts)) };
  if (result && !result.error) result.modeChosen = asked === 'auto' ? 'auto' : 'you';
  return result;
}

module.exports = { runAny };
