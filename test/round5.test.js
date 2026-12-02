'use strict';

// Round 5 tests: watch online, compare, news, trust marks, point-and-pick, refine.
// Loaded by run-tests.js with its fake internet.

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { detectEpisode, hasEpisode, readWatchPage } = require('../lib/episodes');
const { detectCompare, parseInfobox } = require('../lib/profile');
const { detectNews, parseRss } = require('../lib/news');
const { detectImages } = require('../lib/images');
const { trustOf, groupSame } = require('../lib/trust');
const { pageBlocks } = require('../lib/extract');
const { runAny, autoMode } = require('../lib/run');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const ddgResult = (url, title, snippet) => `<div class="result results_links results_links_deep web-result"><div class="links_main links_deep result__body"><h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(url)}&amp;rut=x">${title}</a></h2><a class="result__snippet" href="#">${snippet}</a></div></div>`;

module.exports = (test, fakeInternet) => {
  test('episodes: finds the show and the episode in English and Bangla', () => {
    assert.deepStrictEqual(detectEpisode('Naruto Shippuden episode 112'), { show: 'Naruto Shippuden', episode: 112, season: null, kind: 'episode' });
    const bn = detectEpisode('নারুটো শিপুডেন ১১২ নাম্বার এপিসোড');
    assert.strictEqual(bn.episode, 112);
    assert.strictEqual(bn.kind, 'episode');
    const s = detectEpisode('Breaking Bad s02e05');
    assert.strictEqual(s.season, 2);
    assert.strictEqual(s.episode, 5);
    assert.strictEqual(detectEpisode('Galaxy S24 Ultra price'), null);
    assert.ok(hasEpisode('Naruto Shippuden Episode 112 English Sub', '', 112));
    assert.ok(!hasEpisode('Naruto Shippuden Episode 113', '', 112));
    assert.ok(!hasEpisode('Naruto Shippuden Episode 1120', '', 112));
  });

  test('episodes: reads a watch page for its player', () => {
    const w = readWatchPage('<html><head><title>Ep 112</title><meta property="og:image" content="https://x.test/a.jpg"></head><body><iframe src="https://player.test/e/1"></iframe></body></html>', 'https://x.test/ep-112');
    assert.strictEqual(w.hasPlayer, true);
    assert.strictEqual(w.image, 'https://x.test/a.jpg');
  });

  test('watch search: right episode first, other episodes left out', async () => {
    const ddg = `<html><body><div id="links" class="results">${[
      ddgResult('https://anime.test/naruto-shippuden-episode-112', 'Naruto Shippuden Episode 112 English Sub', 'Watch Naruto Shippuden episode 112 online.'),
      ddgResult('https://anime.test/naruto-shippuden-episode-113', 'Naruto Shippuden Episode 113 English Sub', 'Watch Naruto Shippuden episode 113 online.'),
      ddgResult('https://wiki.test/naruto-112', 'Naruto Shippuden episode 112 - A Place to Return To', 'Episode 112 of Naruto Shippuden aired in 2009.'),
      ddgResult('https://other.test/one-piece', 'One Piece episode 112', 'Watch One Piece.')
    ].join('')}</div></body></html>`;
    const player = (n) => `<html><head><title>Naruto Shippuden Episode ${n}</title></head><body><h1>Naruto Shippuden Episode ${n}</h1><iframe src="https://player.test/e/${n}" allowfullscreen></iframe><p>Naruto Shippuden episode ${n} English sub</p></body></html>`;
    const { fetchImpl } = fakeInternet({
      'https://html.duckduckgo.com/html/': { body: ddg },
      'https://anime.test/naruto-shippuden-episode-112': { body: player(112) },
      'https://anime.test/naruto-shippuden-episode-113': { body: player(113) },
      'https://wiki.test/naruto-112': { body: '<html><head><title>Naruto Shippuden episode 112</title></head><body><p>Naruto Shippuden episode 112 is called A Place to Return To.</p></body></html>' }
    });
    const d = await runAny({ query: 'Naruto Shippuden episode 112' }, { fetchImpl, engines: ['DuckDuckGo'] });
    assert.strictEqual(d.mode, 'watch');
    assert.strictEqual(d.episode, 112);
    assert.ok(d.watch.length >= 2, 'found watch pages');
    assert.strictEqual(d.watch[0].url, 'https://anime.test/naruto-shippuden-episode-112');
    assert.strictEqual(d.watch[0].hasPlayer, true);
    assert.ok(!d.watch.some((w) => /113|one-piece/.test(w.url)), 'other episodes and shows left out');
  });

  test('auto picks the right kind of search', () => {
    assert.strictEqual(autoMode('Naruto Shippuden episode 112'), 'watch');
    assert.strictEqual(autoMode('Messi vs Ronaldo'), 'compare');
    assert.strictEqual(autoMode('bangladesh cricket news'), 'news');
    assert.strictEqual(autoMode('Sajek Valley photos'), 'images');
    assert.strictEqual(autoMode('Sajek Valley travel video'), 'videos');
    assert.strictEqual(autoMode('Galaxy S24 Ultra price in Bangladesh'), 'answers');
    assert.ok(detectNews('আজকের খবর'));
    assert.ok(detectImages('সাজেকের ছবি'));
  });

  test('compare: reads A vs B in English and Bangla', () => {
    assert.deepStrictEqual(detectCompare('Messi vs Ronaldo'), ['Messi', 'Ronaldo']);
    assert.deepStrictEqual(detectCompare('মেসি বনাম রোনালদো'), ['মেসি', 'রোনালদো']);
    assert.deepStrictEqual(detectCompare('compare iPhone 15 and Galaxy S24'), ['iPhone 15', 'Galaxy S24']);
    assert.strictEqual(detectCompare('Lionel Messi'), null);
    const box = parseInfobox('<table class="infobox"><tr><th>Born</th><td>24 June 1987</td></tr><tr><th>Height</th><td>1.70 m</td></tr></table>');
    assert.deepStrictEqual(box.rows.map((r) => r.label), ['Born', 'Height']);
  });

  test('news: reads a feed and groups the same story', () => {
    const xml = `<rss><channel>
      <item><title>Bangladesh beat Sri Lanka by 5 wickets - Prothom Alo</title><link>https://prothomalo.test/a</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><source url="https://prothomalo.com">Prothom Alo</source></item>
      <item><title>Bangladesh beat Sri Lanka by five wickets - Daily Star</title><link>https://thedailystar.test/b</link><pubDate>Tue, 01 Dec 2026 11:00:00 GMT</pubDate><source url="https://thedailystar.net">The Daily Star</source></item>
    </channel></rss>`;
    const items = parseRss(xml);
    assert.strictEqual(items.length, 2);
    assert.ok(!/Prothom Alo$/.test(items[0].title), 'source tail taken off the title');
    const g = groupSame([{ text: 'Bangladesh beat Sri Lanka by 5 wickets', url: 'https://a.test/1' }, { text: 'Bangladesh beat Sri Lanka by 5 wickets in Colombo', url: 'https://b.test/2' }, { text: 'Rain stops play in Sylhet', url: 'https://c.test/3' }], (x) => x.text, (x) => x.url, 0.6);
    assert.strictEqual(g.length, 2);
    assert.deepStrictEqual(g[0].alsoOn, ['https://b.test/2']);
  });

  test('trust: known sites get a mark', () => {
    assert.strictEqual(trustOf('https://en.wikipedia.org/wiki/Lionel_Messi'), 'reference');
    assert.strictEqual(trustOf('https://www.prothomalo.com/sports'), 'news');
    assert.strictEqual(trustOf('https://www.dhaka.gov.bd/'), 'official');
    assert.strictEqual(trustOf('https://random-blog.test/'), '');
  });

  test('point and pick: page parts know their repeating list', () => {
    const blocks = pageBlocks(fx('list.html'), 'https://shop.test/list');
    assert.ok(blocks.length > 3);
    const price = blocks.find((b) => b.price && b.list);
    assert.ok(price, 'a price inside a list item');
    assert.ok(price.listCount >= 2);
    assert.ok(price.rel && price.sel);
  });

  test('refine: filters the last results in the same chat', async () => {
    const { detectRefine, applyRefine } = await import('../public/js/refine.js');
    assert.deepStrictEqual(detectRefine('only 2025'), { op: 'year', year: '2025', label: 'Only 2025' });
    assert.strictEqual(detectRefine('শুধু ২০২৫').year, '2025');
    assert.strictEqual(detectRefine('newest first').sort, 'newest');
    assert.strictEqual(detectRefine('pinterest বাদে').word, 'pinterest');
    assert.strictEqual(detectRefine('Naruto Shippuden episode 112'), null);
    assert.strictEqual(detectRefine('Messi vs Ronaldo'), null);
    const d = { mode: 'videos', videos: [
      { title: 'Goals 2025', url: 'https://www.youtube.com/watch?v=1', date: '2025-03-01', duration: 100, source: 'YouTube' },
      { title: 'Goals 2023', url: 'https://www.dailymotion.com/video/x', date: '2023-01-01', duration: 2000, source: 'Dailymotion' }
    ] };
    const y = applyRefine(d, detectRefine('only 2025'));
    assert.strictEqual(y.kept, 1);
    assert.strictEqual(y.result.refined.total, 2);
    assert.strictEqual(applyRefine(d, detectRefine('only youtube')).result.videos[0].source, 'YouTube');
    assert.strictEqual(applyRefine(d, detectRefine('longest')).result.videos[0].title, 'Goals 2023');
    assert.deepStrictEqual(applyRefine({ mode: 'answers', summary: [] }, detectRefine('only videos')), { needSearch: 'videos' });
  });
  test('episode titles: read from the page source (wikitext)', () => {
    const { episodeRowsWikitext } = require('../lib/epinfo');
    const rows = episodeRowsWikitext("{{#invoke:Episode list|sublist\n| 1 = Naruto: Shippuden season 5\n| EpisodeNumber = 112\n| EpisodeNumber2 = 24\n| Title = A Place to Return To<ref>x</ref>\n| OriginalAirDate = {{Start date|2009|5|28}}\n}}\n{{Japanese episode list\n| EpisodeNumber = 113\n| EnglishTitle = [[Orochimaru|The Serpent's]] Pupil\n}}");
    assert.strictEqual(rows.length, 2);
    assert.deepStrictEqual([rows[0].overall, rows[0].inSeason, rows[0].title, rows[0].date], [112, 24, 'A Place to Return To', '2009-05-28']);
    assert.strictEqual(rows[1].title, "The Serpent's Pupil");
  });
  test('answers: picture captions and labels are not summary lines', () => {
    const { rankPassages, summarise, isFragment } = require('../lib/rank');
    assert.ok(isFragment('From top: Sajek Valley ViewSunrise from Konglak HillKonglak HillView from Helipad'));
    assert.ok(isFragment('Interactive map of Sajek Valley'));
    assert.ok(!isFragment('Sajek Valley is a popular tourist spot in Bangladesh.'));
    const ps = [
      { text: 'From top: Sajek Valley ViewSunrise from Konglak HillKonglak HillView from Helipad', section: '', pageTitle: 'Sajek Valley - Wikipedia', url: 'u' },
      { text: 'Interactive map of Sajek Valley', section: '', pageTitle: 'Sajek Valley - Wikipedia', url: 'u' },
      { text: 'Sajek Valley (Bengali: সাজেক উপত্যকা) is a popular tourist spot in Bangladesh, situated among the hills of the Kasalong range.', section: '', pageTitle: 'Sajek Valley - Wikipedia', url: 'u' }
    ];
    const ranked = rankPassages(ps, 'Sajek Valley');
    assert.ok(ranked[0].text.startsWith('Sajek Valley (Bengali'));
    assert.ok(summarise(ranked, 'Sajek Valley')[0].text.startsWith('Sajek Valley (Bengali'));
  });
};
