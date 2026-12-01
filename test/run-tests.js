'use strict';

// Offline tests: a fake internet made of the files in test/fixtures.
// Run: npm test

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScrape } = require('../lib/scrape');
const { parseDuckDuckGo, parseBing, buildSearchQuery } = require('../lib/search');
const { suggestSelectors, findRule } = require('../lib/extract');
const { rankPassages } = require('../lib/rank');
const { isPublicHttpUrl } = require('../lib/guard');
const { clearRobotsCache } = require('../lib/robots');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

function fakeInternet(overrides = {}) {
  const pages = {
    'https://html.duckduckgo.com/html/': { body: fx('ddg.html') },
    'https://www.bing.com/search': { body: fx('bing.html') },
    'https://phones.test/s24-ultra': { body: fx('product.html') },
    'https://news.test/review': { body: fx('review.html') },
    'https://shop.test/list': { body: fx('list.html') },
    'https://private.test/secret': { body: '<p>secret stuff that should never be read by the bot at all</p>' },
    'https://private.test/robots.txt': { body: 'User-agent: *\nDisallow: /secret\n', type: 'text/plain' },
    'https://wall.test/page': { status: 403, body: fx('wall.html') },
    ...overrides
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const key = Object.keys(pages).find((k) => url === k || (url.startsWith(k) && (k.endsWith('/') || url[k.length] === '?')));
    const p = key && pages[key];
    if (!p) return new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } });
    return new Response(p.body, { status: p.status || 200, headers: { 'content-type': p.type || 'text/html; charset=utf-8' } });
  };
  return { fetchImpl, calls };
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('parses DuckDuckGo results, skips ads, decodes links', () => {
  const r = parseDuckDuckGo(fx('ddg.html'));
  assert.strictEqual(r[0].url, 'https://phones.test/s24-ultra');
  assert.ok(!r.some((x) => /Ad result/.test(x.title)));
  assert.ok(r[0].snippet.includes('154,999'));
});

test('parses Bing results incl. wrapped links', () => {
  const r = parseBing(fx('bing.html'));
  assert.strictEqual(r[0].url, 'https://phones.test/s24-ultra');
  assert.strictEqual(r[1].url, 'https://news.test/review');
});

test('builds the search text', () => {
  assert.strictEqual(buildSearchQuery({ query: 's24 price', mustWords: ['256GB'], excludeWords: ['used'], site: 'a.com' }), 's24 price "256GB" -used site:a.com');
});

test('full run: search, robots, blocked, facts, ranking, summary', async () => {
  clearRobotsCache();
  const { fetchImpl } = fakeInternet();
  const d = await runScrape({ query: 'Galaxy S24 Ultra price in Bangladesh', maxPages: 8 }, { fetchImpl });
  const byUrl = Object.fromEntries(d.pages.map((p) => [p.url, p]));
  assert.ok(/DuckDuckGo/.test(d.searches[0].engine));
  assert.ok(!byUrl['https://phones.test/doc.pdf'], 'pdf skipped');
  assert.strictEqual(byUrl['https://private.test/secret'].status, 'skipped', 'robots.txt respected');
  assert.strictEqual(byUrl['https://wall.test/page'].status, 'blocked');
  const prod = byUrl['https://phones.test/s24-ultra'];
  assert.strictEqual(prod.status, 'ok');
  assert.strictEqual(prod.facts.price, 'BDT 154999');
  assert.strictEqual(prod.facts.brand, 'Samsung');
  assert.ok(prod.facts.rating.startsWith('4.6'));
  assert.strictEqual(prod.facts.image, 'https://phones.test/img/s24.jpg');
  assert.ok(/154,999/.test(prod.passages[0].text), 'best passage is the price paragraph: ' + prod.passages[0].text);
  assert.ok(!prod.passages.some((p) => /Copyright/.test(p.text)), 'footer removed');
  assert.ok(!prod.passages.some((p) => /tracking/.test(p.text)), 'scripts removed');
  assert.strictEqual(d.pages[0].url, 'https://phones.test/s24-ultra', 'product page ranked first');
  assert.ok(d.summary.length >= 1 && /154,999/.test(d.summary[0].text), 'summary starts with the price');
  assert.strictEqual(byUrl['https://news.test/review'].facts.author, 'A. Writer');
});

test('falls back to Bing when DuckDuckGo blocks', async () => {
  clearRobotsCache();
  const { fetchImpl } = fakeInternet({ 'https://html.duckduckgo.com/html/': { status: 202, body: '<html><body><div class="anomaly-modal">captcha</div></body></html>' } });
  const d = await runScrape({ query: 'S24 Ultra battery', maxPages: 3 }, { fetchImpl });
  assert.ok(/Bing/.test(d.searches[0].engine) && !/DuckDuckGo/.test(d.searches[0].engine), d.searches[0].engine);
  assert.ok(d.pages.some((p) => p.status === 'ok'));
});

test('engines that return off-topic junk are ignored', async () => {
  clearRobotsCache();
  const junk = '<ol><li class="b_algo"><h2><a href="https://www.bestbuy.com/">Best Buy official store</a></h2><p>Shop deals</p></li><li class="b_algo"><h2><a href="https://en.wikipedia.org/wiki/Best">Best - Wikipedia</a></h2><p>Best may refer to</p></li><li class="b_algo"><h2><a href="https://www.merriam-webster.com/dictionary/best">BEST Definition</a></h2><p>meaning</p></li></ol>';
  const { fetchImpl } = fakeInternet({ 'https://html.duckduckgo.com/html/': { status: 202, body: 'anomaly-modal captcha' }, 'https://www.bing.com/search': { body: junk } });
  const d = await runScrape({ query: 'best time to visit Sajek Valley', maxPages: 3 }, { fetchImpl });
  assert.strictEqual(d.pages.length, 0, 'no junk pages read');
  assert.ok(d.searches[0].tried.some((t) => t.engine === 'Bing' && /ignored/.test(t.note)));
  assert.ok(d.warnings.length);
});

test('Bing answering a different query is ignored', () => {
  const { bingUsedQuery } = require('../lib/search');
  assert.strictEqual(bingUsedQuery('<input id="sb_form_q" name="q" value="best &amp; more">'), 'best & more');
});

test('Wikipedia results are read', () => {
  const { parseWikipedia } = require('../lib/search');
  const r = parseWikipedia(JSON.stringify({ query: { search: [{ title: 'Sajek Valley', snippet: '<span>Sajek</span> is a union' }] } }), 'en');
  assert.strictEqual(r[0].url, 'https://en.wikipedia.org/wiki/Sajek_Valley');
  assert.strictEqual(r[0].snippet, 'Sajek is a union');
});

test('Marginalia results are read', () => {
  const { parseMarginalia } = require('../lib/search');
  const r = parseMarginalia(JSON.stringify({ results: [{ url: 'https://example.com/sajek', title: 'Sajek guide', description: 'Go in autumn' }, { url: 'javascript:alert(1)', title: 'bad' }] }));
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].title, 'Sajek guide');
  assert.strictEqual(r[0].snippet, 'Go in autumn');
});

test('Yahoo results are read and unwrapped', () => {
  const { parseYahoo } = require('../lib/search');
  const html = '<div class="dd algo algo-sr"><div class="compTitle"><h3 class="title"><a href="https://r.search.yahoo.com/_ylt=x;_ylu=y/RV=2/RE=1/RO=10/RU=https%3a%2f%2fwww.travel.test%2fsajek-valley%2f/RK=2/RS=abc-"><span class="d-ib">www.travel.test › sajek</span>Sajek Valley travel guide</a></h3></div><div class="compText"><p>Best time to visit Sajek is October to March.</p></div></div>';
  const r = parseYahoo(html);
  assert.strictEqual(r[0].url, 'https://www.travel.test/sajek-valley/');
  assert.strictEqual(r[0].title, 'Sajek Valley travel guide');
  assert.ok(r[0].snippet.includes('October'));
});

test('site filter keeps only that site', async () => {
  clearRobotsCache();
  const { fetchImpl, calls } = fakeInternet();
  const d = await runScrape({ query: 'S24 Ultra battery', sites: 'news.test' }, { fetchImpl });
  assert.ok(calls.some((c) => decodeURIComponent(c).includes('site:news.test')));
  assert.ok(d.pages.every((p) => p.url.includes('news.test')));
});

test('must-include and leave-out words', async () => {
  clearRobotsCache();
  const { fetchImpl } = fakeInternet();
  const d = await runScrape({ query: 'S24 Ultra', mustWords: ['mAh'], excludeWords: ['zoom'], maxPages: 6 }, { fetchImpl });
  const review = d.pages.find((p) => p.url === 'https://news.test/review');
  assert.strictEqual(review.status, 'filtered');
  const prod = d.pages.find((p) => p.url === 'https://phones.test/s24-ultra');
  assert.strictEqual(prod.status, 'ok');
  assert.ok(/mAh/.test(prod.passages[0].text));
});

test('site rules: single fields and list items', async () => {
  clearRobotsCache();
  const { fetchImpl } = fakeInternet();
  const rules = {
    'phones.test': { fields: [{ name: 'Name', selector: 'h1.product-title' }, { name: 'Price', selector: '.price' }, { name: 'Chipset', selector: 'table.specs td' }] },
    'shop.test': { listSelector: '.product-card', fields: [{ name: 'Phone', selector: '.name' }, { name: 'Price', selector: '.price' }, { name: 'Link', selector: 'a', attr: 'href' }] }
  };
  const d = await runScrape({ query: 'Samsung phone price', urls: ['https://phones.test/s24-ultra', 'https://shop.test/list'], rules }, { fetchImpl });
  const prod = d.pages.find((p) => p.url === 'https://phones.test/s24-ultra');
  assert.deepStrictEqual(prod.rule.fields, { Name: 'Samsung Galaxy S24 Ultra', Price: '৳ 154,999', Chipset: 'Snapdragon 8 Gen 3' });
  assert.strictEqual(d.items.length, 4);
  assert.strictEqual(d.items[2].Phone, 'Galaxy A55');
  assert.strictEqual(d.items[0].Link, 'https://shop.test/p/1');
});

test('rule matching by domain incl. www and subdomains', () => {
  const rules = { 'www.example.com': { fields: [] }, 'blog.example.com': { fields: [{ name: 'x', selector: 'y' }] } };
  assert.strictEqual(findRule('https://example.com/a', rules).domain, 'example.com');
  assert.strictEqual(findRule('https://blog.example.com/a', rules).domain, 'blog.example.com');
  assert.strictEqual(findRule('https://other.com/a', rules), null);
});

test('selector suggestions find title, price and repeating cards', () => {
  const s = suggestSelectors(fx('product.html'), 'https://phones.test/s24-ultra');
  assert.ok(s.fields.some((f) => f.selector === 'span.price' && f.sample.includes('154,999')), JSON.stringify(s.fields));
  assert.ok(s.fields.some((f) => f.selector === 'h1.product-title'));
  const l = suggestSelectors(fx('list.html'), 'https://shop.test/list');
  assert.ok(l.lists.some((x) => x.selector === 'div.product-card' && x.count === 4), JSON.stringify(l.lists));
});

test('Bangla text is matched', () => {
  const r = rankPassages([{ text: 'ঢাকায় আজকের আবহাওয়া রোদেলা থাকবে এবং তাপমাত্রা ৩০ ডিগ্রি।' }, { text: 'Something else entirely about cooking rice.' }], 'ঢাকা আবহাওয়া আজকের');
  assert.strictEqual(r.length, 1);
  assert.ok(r[0].text.startsWith('ঢাকায়'));
});

test('private network links are refused', () => {
  assert.strictEqual(isPublicHttpUrl('http://localhost:3000/x'), false);
  assert.strictEqual(isPublicHttpUrl('http://192.168.1.1/'), false);
  assert.strictEqual(isPublicHttpUrl('http://169.254.169.254/latest'), false);
  assert.strictEqual(isPublicHttpUrl('file:///etc/passwd'), false);
  assert.strictEqual(isPublicHttpUrl('https://example.com/page'), true);
});

test('no query and no links gives a clear message', async () => {
  const d = await runScrape({ query: '  ' }, { fetchImpl: fakeInternet().fetchImpl });
  assert.ok(d.error);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); }
    catch (e) { failed++; console.log('  ✗ ' + t.name + '\n    ' + (e && e.message)); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  process.exit(failed ? 1 : 0);
})();
