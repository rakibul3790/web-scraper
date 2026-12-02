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

// ---------- videos, links, translate ----------
const video = require('../lib/video');
const links = require('../lib/links');
const { runAny } = require('../lib/run');
const { translateText } = require('../lib/translate');

test('understands video, YouTube and link requests (English and Bangla)', () => {
  let i = video.detectIntent('Sajek Valley travel videos on YouTube');
  assert.strictEqual(i.mode, 'videos'); assert.strictEqual(i.youtubeOnly, true); assert.ok(/sajek valley/i.test(i.topic));
  i = video.detectIntent('how to make tea video');
  assert.strictEqual(i.mode, 'videos'); assert.strictEqual(i.youtubeOnly, false);
  i = video.detectIntent('ইউটিউব থেকে সাজেক ভ্যালির ভিডিও দাও');
  assert.strictEqual(i.mode, 'videos'); assert.strictEqual(i.youtubeOnly, true); assert.ok(i.topic.includes('সাজেক'));
  assert.strictEqual(video.detectIntent('pdf links for class 10 math').mode, 'links');
  assert.strictEqual(video.detectIntent('Samsung S24 price').mode, 'answers');
});

test('recognises video links from YouTube, Vimeo and Dailymotion', () => {
  assert.strictEqual(video.videoIdOf('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5').id, 'yt:dQw4w9WgXcQ');
  assert.strictEqual(video.videoIdOf('https://youtu.be/dQw4w9WgXcQ').id, 'yt:dQw4w9WgXcQ');
  assert.strictEqual(video.videoIdOf('https://www.youtube.com/shorts/dQw4w9WgXcQ').id, 'yt:dQw4w9WgXcQ');
  assert.strictEqual(video.videoIdOf('https://vimeo.com/123456789').id, 'vimeo:123456789');
  assert.strictEqual(video.videoIdOf('https://www.dailymotion.com/video/x8abcd1').id, 'dm:x8abcd1');
  assert.strictEqual(video.videoIdOf('https://example.com/page'), null);
});

test('finds videos inside a web page', () => {
  const html = `<html><head><title>Sajek trip</title><meta property="og:video" content="https://www.youtube.com/embed/aaaaaaaaaaa"></head><body>
    <iframe src="https://player.vimeo.com/video/987654"></iframe>
    <a href="https://www.dailymotion.com/video/x7zzzz9">Sajek drone</a>
    <script type="application/ld+json">{"@type":"VideoObject","name":"Sajek valley sunrise","embedUrl":"https://www.youtube.com/embed/bbbbbbbbbbb","duration":"PT4M10S"}</script>
  </body></html>`;
  const ids = video.extractVideos(html, 'https://blog.test/sajek').map((v) => v.id);
  for (const id of ['yt:aaaaaaaaaaa', 'yt:bbbbbbbbbbb', 'vimeo:987654', 'dm:x7zzzz9']) assert.ok(ids.includes(id), id + ' missing: ' + ids);
  assert.strictEqual(video.isoDuration('PT1H2M3S'), 3723);
});

test('reads a YouTube watch page', () => {
  const html = `<html><head><meta property="og:title" content="Sajek Valley 4K"><meta itemprop="uploadDate" content="2024-03-01"></head>
    <body><span itemprop="author"><link itemprop="name" content="Travel BD"></span><script>var x={"lengthSeconds":"615","viewCount":"12345"}</script></body></html>`;
  const v = video.parseYouTubeWatch(html, 'ccccccccccc');
  assert.strictEqual(v.title, 'Sajek Valley 4K'); assert.strictEqual(v.channel, 'Travel BD');
  assert.strictEqual(v.duration, 615); assert.strictEqual(v.views, 12345);
  assert.ok(v.thumbnail.includes('ccccccccccc'));
});

test('video search mixes several sources and applies filters', async () => {
  const dmBody = JSON.stringify({ list: [
    { id: 'x1aaaa', title: 'Sajek Valley tour', 'owner.screenname': 'dm1', duration: 300, created_time: 1700000000, views_total: 50, thumbnail_360_url: 'https://s1.dmcdn.net/a.jpg' },
    { id: 'x2bbbb', title: 'Sajek Valley clouds', 'owner.screenname': 'dm2', duration: 4000, created_time: 1700000000 },
    { id: 'x3cccc', title: 'Sajek Valley road', 'owner.screenname': 'dm3', duration: 500, created_time: 1700000000 }
  ] });
  const cmBody = JSON.stringify({ query: { pages: {
    1: { pageid: 11, index: 1, title: 'File:Sajek_Valley_morning.webm', imageinfo: [{ mediatype: 'VIDEO', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Sajek_Valley_morning.webm', duration: 400, thumburl: 'https://upload.wikimedia.org/t.jpg' }] },
    2: { pageid: 12, index: 2, title: 'File:Sajek_Valley_hills.webm', imageinfo: [{ mediatype: 'VIDEO', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Sajek_Valley_hills.webm', duration: 600 }] }
  } } });
  const { fetchImpl } = fakeInternet({
    'https://api.dailymotion.com/videos': { body: dmBody, type: 'application/json' },
    'https://commons.wikimedia.org/w/api.php': { body: cmBody, type: 'application/json' }
  });
  const r = await video.runVideoSearch({ query: 'Sajek Valley video', sources: ['dailymotion', 'commons'], length: 'medium' }, { fetchImpl, engines: [] });
  assert.strictEqual(r.mode, 'videos');
  const srcs = r.videos.map((v) => v.source);
  assert.ok(srcs.includes('Dailymotion') && srcs.includes('Wikimedia Commons'), srcs.join());
  assert.strictEqual(srcs[0] === srcs[1], false, 'sources should take turns');
  assert.ok(!r.videos.some((v) => v.duration === 4000), 'long video should be filtered out');
  assert.strictEqual(r.videos.length, 4);
});

test('YouTube in the request means YouTube only', async () => {
  const { fetchImpl, calls } = fakeInternet();
  const r = await video.runVideoSearch({ query: 'cat drawing YouTube' }, { fetchImpl, engines: [] });
  assert.strictEqual(r.youtubeOnly, true);
  assert.deepStrictEqual(r.sources.map((s) => s.name), ['YouTube']);
  assert.ok(!calls.some((u) => u.includes('dailymotion') || u.includes('commons')));
});

test('link mode: reads a page and sorts its links by type', async () => {
  const html = `<html><body><a href="/files/book.pdf">Math book PDF</a><a href="https://x.test/a.docx">Notes</a>
    <a href="/pic.jpg">Photo</a><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Video</a><a href="/about">About us</a><a href="#top">Top</a></body></html>`;
  const { fetchImpl } = fakeInternet({ 'https://school.test/page': { body: html } });
  const r = await links.runLinkSearch({ query: '', urls: ['https://school.test/page'] }, { fetchImpl, engines: [] });
  assert.strictEqual(r.mode, 'links');
  const byUrl = Object.fromEntries(r.links.map((l) => [l.url, l.type]));
  assert.strictEqual(byUrl['https://school.test/files/book.pdf'], 'pdf');
  assert.strictEqual(byUrl['https://x.test/a.docx'], 'document');
  assert.strictEqual(byUrl['https://school.test/pic.jpg'], 'image');
  assert.strictEqual(byUrl['https://www.youtube.com/watch?v=dQw4w9WgXcQ'], 'video');
  const pdfOnly = await links.runLinkSearch({ query: 'pdf', urls: ['https://school.test/page'] }, { fetchImpl, engines: [] });
  assert.ok(pdfOnly.links.length >= 1 && pdfOnly.links.every((l) => l.type === 'pdf'));
});

test('auto mode sends each request to the right search', async () => {
  const { fetchImpl } = fakeInternet({ 'https://school.test/page': { body: '<a href="/x.pdf">x</a>' } });
  const v = await runAny({ query: 'cat drawing video', sources: ['dailymotion'] }, { fetchImpl, engines: [] });
  assert.strictEqual(v.mode, 'videos');
  const l = await runAny({ query: 'pdf links', urls: ['https://school.test/page'] }, { fetchImpl, engines: [] });
  assert.strictEqual(l.mode, 'links');
  const forced = await runAny({ mode: 'links', query: 'anything', urls: ['https://school.test/page'] }, { fetchImpl, engines: [] });
  assert.strictEqual(forced.mode, 'links');
});

test('translation: free service answer and limits', async () => {
  const { fetchImpl } = fakeInternet({ 'https://api.mymemory.translated.net/get': { body: JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'Sajek Valley video' } }), type: 'application/json' } });
  const ok = await translateText('সাজেক ভ্যালির ভিডিও', 'bn', 'en', { fetchImpl });
  assert.strictEqual(ok.text, 'Sajek Valley video');
  assert.ok((await translateText('hi', 'en', 'fr', { fetchImpl })).error);
  const q = fakeInternet({ 'https://api.mymemory.translated.net/get': { body: JSON.stringify({ responseStatus: 429, responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS' } }), type: 'application/json' } });
  assert.ok(/limit/i.test((await translateText('hello', 'en', 'bn', { fetchImpl: q.fetchImpl })).error));
});

test('videos that miss the main topic word are dropped when enough match', async () => {
  const list = ['Sajek Valley travel 1', 'Sajek Valley travel 2', 'Sajek Valley travel 3', 'Sajek Valley travel 4', 'Kumrat Valley travel', 'Sun Valley travel guide']
    .map((title, i) => ({ id: 'x' + i + 'abc', title, duration: 300, created_time: 1700000000 }));
  const { fetchImpl } = fakeInternet({ 'https://api.dailymotion.com/videos': { body: JSON.stringify({ list }), type: 'application/json' } });
  const r = await video.runVideoSearch({ query: 'Sajek Valley travel video', sources: ['dailymotion'] }, { fetchImpl, engines: [] });
  assert.strictEqual(r.videos.length, 4);
  assert.ok(r.videos.every((v) => v.title.startsWith('Sajek')));
  // even when only a few fit, the other places stay out
  const few = ['Sajek Valley trip', 'Kumrat Valley travel', 'Sun Valley travel guide', 'Hunter Valley travel'].map((title, i) => ({ id: 'y' + i + 'abc', title, duration: 300, created_time: 1700000000 }));
  const f2 = fakeInternet({ 'https://api.dailymotion.com/videos': { body: JSON.stringify({ list: few }), type: 'application/json' } });
  const r2 = await video.runVideoSearch({ query: 'Sajek Valley travel video', sources: ['dailymotion'] }, { fetchImpl: f2.fetchImpl, engines: [] });
  assert.deepStrictEqual(r2.videos.map((v) => v.title), ['Sajek Valley trip']);
});

test('favourite sites go first and hidden sites are removed', () => {
  const { applySitePrefs } = require('../lib/run');
  const vids = { mode: 'videos', videos: [
    { url: 'https://a.com/v1', title: 'a' }, { url: 'https://www.fav.com/v2', title: 'fav' }, { url: 'https://bad.com/v3', title: 'bad' },
    { url: 'https://x.com/v4', foundOn: 'https://bad.com/page', title: 'found on bad' }
  ], stats: { videos: 4 } };
  const v = applySitePrefs(vids, ['fav.com'], ['bad.com']);
  assert.deepStrictEqual(v.videos.map((x) => x.title), ['fav', 'a']);
  const links = { mode: 'links', links: [{ url: 'https://a.com/1' }, { url: 'https://sub.bad.com/2' }, { url: 'https://fav.com/3' }], pages: [] };
  const l = applySitePrefs(links, ['fav.com'], ['bad.com']);
  assert.deepStrictEqual(l.links.map((x) => x.url), ['https://fav.com/3', 'https://a.com/1']);
  const same = applySitePrefs({ mode: 'links', links: [{ url: 'https://a.com/1' }], pages: [] }, [], []);
  assert.strictEqual(same.links.length, 1);
});

test('page preview, tables and watch values', () => {
  const { pagePreview, pageTables, watchValue } = require('../lib/page');
  const wiki = pageTables('<table><tr><th><style>.x{y:z}</style>Area</th><th>Size</th></tr><tr><td>Dhaka<sup class="reference">[8]</sup></td><td>5</td></tr></table><table class="navbox"><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>');
  assert.deepStrictEqual(wiki.map((t) => t.rows), [[['Area', 'Size'], ['Dhaka', '5']]]);
  const html = `<html><head><title>Phone shop</title><meta name="description" content="Best phones">
    <script type="application/ld+json">{"@type":"Product","name":"S24","offers":{"price":"145000","priceCurrency":"BDT"}}</script></head>
    <body><nav>Home</nav><main><h1>Galaxy S24 Ultra</h1><p>The Galaxy S24 Ultra is a large phone with a titanium frame and a built in pen for notes.</p>
    <h2>Prices</h2><table><thead><tr><th>Model</th><th>Price</th></tr></thead><tbody><tr><td>256GB</td><td>145,000</td></tr><tr><td colspan="2">Note</td></tr></tbody></table>
    <table><tr><td>only one row</td></tr></table><div id="stock">In stock</div></main></body></html>`;
  const p = pagePreview(html, 'https://shop.example/s24');
  assert.strictEqual(p.title, 'Phone shop');
  assert.strictEqual(p.price, 'BDT 145000');
  assert.ok(p.paragraphs[0].startsWith('The Galaxy S24 Ultra'));
  assert.strictEqual(p.tableCount, 2);
  const t = pageTables(html);
  assert.strictEqual(t.length, 1);
  assert.deepStrictEqual(t[0].rows, [['Model', 'Price'], ['256GB', '145,000'], ['Note', '']]);
  assert.strictEqual(t[0].header, true);
  assert.strictEqual(t[0].caption, 'Prices');
  const w = watchValue(html, 'https://shop.example/s24', { kind: 'price' });
  assert.strictEqual(w.value, 'BDT 145000');
  assert.ok(w.hash.length === 16);
  const c = watchValue(html, 'https://shop.example/s24', { kind: 'css', selector: '#stock' });
  assert.strictEqual(c.value, 'In stock');
  const bad = watchValue(html, 'https://shop.example/s24', { kind: 'css', selector: '##' });
  assert.ok(bad.note);
  const changed = watchValue(html.replace('In stock', 'Sold out'), 'https://shop.example/s24', { kind: 'text' });
  assert.notStrictEqual(changed.hash, watchValue(html, 'https://shop.example/s24', { kind: 'text' }).hash);
});

// ---------- names (round 4) ----------
const names = require('../lib/names');
const { splitMinus, resolveNames } = require('../lib/filters');

function footballInternet() {
  const ddgItem = (url, title, snip) => `<div class="result results_links web-result"><div class="links_main result__body"><h2 class="result__title"><a class="result__a" href="${url}">${title}</a></h2><a class="result__snippet" href="#">${snip}</a></div></div>`;
  const ddg = '<html><body><div id="links" class="results">' +
    ddgItem('https://foot.test/messi', 'Lionel Messi scores twice for Inter Miami', 'Lionel Messi goals news') +
    ddgItem('https://foot.test/scaloni', 'Lionel Scaloni names Argentina squad', 'Lionel Scaloni coach, Messi news') +
    ddgItem('https://music.test/richie', 'Lionel Richie world tour news', 'Lionel Richie concert goals') +
    '</div></body></html>';
  const page = (title, paras, date) => `<html><head><title>${title}</title>${date ? `<meta property="article:published_time" content="${date}">` : ''}</head><body><article><h1>${title}</h1>${paras.map((p) => `<p>${p}</p>`).join('')}</article></body></html>`;
  return fakeInternet({
    'https://html.duckduckgo.com/html/': { body: ddg },
    'https://www.bing.com/search': { status: 500, body: '' },
    'https://foot.test/messi': { body: page('Lionel Messi scores twice for Inter Miami', ['Lionel Messi scored two goals on Saturday night as Inter Miami won the match comfortably in front of a full stadium.', 'Messi now has twenty goals this season, more than any other player in the league so far this year.'], '2026-12-01T10:00:00Z') },
    'https://foot.test/scaloni': { body: page('Lionel Scaloni names Argentina squad', ['Lionel Scaloni announced the Argentina squad for the next two matches with a few surprise new names in it.', 'Messi was rested by the coach, who said the captain needed time to recover after a long season of goals.'], '2026-10-01T10:00:00Z') },
    'https://music.test/richie': { body: page('Lionel Richie world tour news', ['Lionel Richie announced a new world tour with goals of reaching fans in forty cities over the next year.', 'The singer said the songs and the band are ready, and tickets go on sale next week for every show.']) }
  });
}

test('names: spelling slips, accents and Bangla spellings match', () => {
  assert.strictEqual(names.nameMatch('Messi scored', 'Mesi'), 'exact');
  assert.strictEqual(names.nameMatch('মেসি গোল করেছেন', 'Messi'), 'exact');
  assert.strictEqual(names.nameMatch('Kylian Mbappé goal', 'Kylian Mbappe'), 'exact');
  assert.strictEqual(names.nameMatch('Neymar Jr signs', 'Neimar'), 'exact');
  assert.strictEqual(names.nameMatch('Shakib Al Hasan bowled', 'সাকিব আল হাসান'), 'exact');
  assert.strictEqual(names.nameMatch('Messi and Lionel Scaloni', 'Lionel Messi'), 'all');
  assert.strictEqual(names.nameMatch('Lionel Richie', 'Lionel Messi'), 'some');
  assert.strictEqual(names.nameMatch('Mesut Ozil', 'Messi'), 'none');
  assert.strictEqual(names.nameMatch('Ali Khan', 'Ari'), 'none');
});

test('names: guessed from capital letters, -words split out', () => {
  assert.deepStrictEqual(names.guessNames('Lionel Messi goals 2024'), ['Lionel Messi']);
  assert.deepStrictEqual(names.guessNames('Show me Erling Haaland stats'), ['Erling Haaland']);
  assert.deepStrictEqual(names.guessNames('"Jude Bellingham" news'), ['Jude Bellingham']);
  assert.deepStrictEqual(splitMinus('messi -barcelona -"copa america" news'), { query: 'messi news', minus: ['barcelona', 'copa america'] });
  assert.deepStrictEqual(resolveNames({ exact: true }, 'Lionel Messi goals').names, ['Lionel Messi']);
  assert.deepStrictEqual(resolveNames({ names: ['Messi'] }, 'x').names, ['Messi']);
});

test('names: without a name filter, other Lionels slip in', async () => {
  clearRobotsCache();
  const { fetchImpl } = footballInternet();
  const d = await runScrape({ query: 'Lionel Messi goals' }, { fetchImpl });
  const read = d.pages.filter((p) => p.status === 'ok').map((p) => p.url);
  assert.ok(read.includes('https://music.test/richie'), 'baseline should show the problem');
});

test('names: a pinned name drops pages about someone else', async () => {
  clearRobotsCache();
  const { fetchImpl } = footballInternet();
  const d = await runScrape({ query: 'Lionel Messi goals', names: ['Lionel Messi'] }, { fetchImpl });
  const read = d.pages.filter((p) => p.status === 'ok').map((p) => p.url);
  assert.ok(read.includes('https://foot.test/messi'));
  assert.ok(!read.includes('https://music.test/richie'), read.join());
  assert.strictEqual(d.filter.dropped.name, 1);
  assert.ok(d.summary.every((s) => /messi/i.test(s.text)), JSON.stringify(d.summary));
  const top = d.pages[0];
  assert.strictEqual(top.url, 'https://foot.test/messi');
  assert.ok(top.match >= 80, 'match ' + top.match);
});

test('names: a misspelt word is searched and ranked as the pinned name', async () => {
  clearRobotsCache();
  const { fetchImpl, calls } = footballInternet();
  const d = await runScrape({ query: 'mesi goals', names: ['Lionel Messi'] }, { fetchImpl });
  assert.ok(calls.some((u) => u.includes('q=' + encodeURIComponent('Lionel Messi goals'))), 'search text uses the pinned name');
  assert.ok(d.summary.length >= 1 && d.summary.every((s) => /messi/i.test(s.text)));
});

test('names: exact drops pages where the words are apart', async () => {
  clearRobotsCache();
  const { fetchImpl, calls } = footballInternet();
  const d = await runScrape({ query: 'Lionel Messi goals', exact: true }, { fetchImpl });
  const read = d.pages.filter((p) => p.status === 'ok').map((p) => p.url);
  assert.deepStrictEqual(read, ['https://foot.test/messi']);
  assert.strictEqual(d.filter.dropped.name, 2);
  assert.strictEqual(d.filter.guessed, true);
  assert.ok(calls.some((u) => u.includes(encodeURIComponent('"Lionel Messi"'))), 'exact name is sent to the search as a phrase');
});

test('names: leave-out words and the date filter', async () => {
  clearRobotsCache();
  const { fetchImpl, calls } = footballInternet();
  const d = await runScrape({ query: 'Lionel goals', excludeWords: ['Richie'], since: 'week' }, { fetchImpl, now: Date.parse('2026-12-02T12:00:00Z') });
  const read = d.pages.filter((p) => p.status === 'ok').map((p) => p.url);
  assert.deepStrictEqual(read, ['https://foot.test/messi']);
  assert.strictEqual(d.filter.dropped.excluded, 1);
  assert.strictEqual(d.filter.dropped.date, 1);
  assert.ok(calls.some((u) => u.includes('df=w')), 'asks the engine for this week');
});

test('names: videos must name the person in their own title', async () => {
  const dmBody = JSON.stringify({ list: [
    { id: 'x1aaaa', title: 'Lionel Messi all goals 2026', 'owner.screenname': 'a', duration: 300, created_time: 1700000000 },
    { id: 'x2bbbb', title: 'Lionel Richie live concert', 'owner.screenname': 'b', duration: 300, created_time: 1700000000 },
    { id: 'x3cccc', title: 'Best goals of the week: Messi, Ronaldo', 'owner.screenname': 'c', duration: 300, created_time: 1700000000 },
    { id: 'x4dddd', title: 'মেসির সেরা গোল', 'owner.screenname': 'd', duration: 300, created_time: 1700000000 }
  ] });
  const { fetchImpl } = fakeInternet({ 'https://api.dailymotion.com/videos': { body: dmBody, type: 'application/json' } });
  const pinned = await video.runVideoSearch({ query: 'Lionel Messi goals video', sources: ['dailymotion'], names: ['Messi'] }, { fetchImpl, engines: [] });
  const ids = pinned.videos.map((v) => v.id).sort();
  assert.deepStrictEqual(ids, ['dm:x1aaaa', 'dm:x3cccc', 'dm:x4dddd']);
  assert.strictEqual(pinned.filter.dropped.name, 1);
  assert.ok(pinned.videos.every((v) => typeof v.match === 'number'));
  const exact = await video.runVideoSearch({ query: 'Lionel Messi goals video', sources: ['dailymotion'], exact: true }, { fetchImpl, engines: [] });
  assert.deepStrictEqual(exact.videos.map((v) => v.id), ['dm:x1aaaa']);
  const noRon = await video.runVideoSearch({ query: 'Messi goals video', sources: ['dailymotion'], excludeWords: ['Ronaldo'] }, { fetchImpl, engines: [] });
  assert.ok(!noRon.videos.some((v) => v.id === 'dm:x3cccc'));
});

test('names: -words in the box and only-sites work in every mode', async () => {
  const dmBody = JSON.stringify({ list: [
    { id: 'x1aaaa', title: 'Messi goals', 'owner.screenname': 'a', duration: 300, created_time: 1700000000 },
    { id: 'x3cccc', title: 'Messi and Ronaldo goals', 'owner.screenname': 'c', duration: 300, created_time: 1700000000 }
  ] });
  const { fetchImpl } = fakeInternet({ 'https://api.dailymotion.com/videos': { body: dmBody, type: 'application/json' } });
  const v = await runAny({ query: 'Messi goals video -Ronaldo', sources: ['dailymotion'] }, { fetchImpl, engines: [] });
  assert.deepStrictEqual(v.videos.map((x) => x.id), ['dm:x1aaaa']);
  const only = await runAny({ query: 'Messi goals video', sources: ['dailymotion'], sites: ['youtube.com'] }, { fetchImpl, engines: [] });
  assert.strictEqual(only.videos.length, 0);
  assert.strictEqual(only.filter.dropped.site, 2);
});

require('./round5.test.js')(test, fakeInternet);

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('  ✓ ' + t.name); }
    catch (e) { failed++; console.log('  ✗ ' + t.name + '\n    ' + (e && e.message)); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  process.exit(failed ? 1 : 0);
})();
