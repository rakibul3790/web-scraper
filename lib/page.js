'use strict';

// One page, three jobs: a short preview, the tables on it, and a value to watch.

const cheerio = require('cheerio');
const crypto = require('crypto');
const { autoFacts, clean } = require('./extract');

const JUNK = 'script, style, noscript, template, svg, iframe, nav, footer, header, form, aside, [role="navigation"], [aria-hidden="true"], .cookie, .cookies, .advert, .ads, .ad';

/** Title, description, picture and the first few paragraphs. */
function pagePreview(html, pageUrl) {
  const $raw = cheerio.load(html);
  const facts = autoFacts($raw, pageUrl, '');
  const $ = cheerio.load(html);
  $(JUNK).remove();
  const paras = [];
  const seen = new Set();
  $('main p, article p, p, li').each((_, el) => {
    if (paras.length >= 8) return false;
    const t = clean($(el).text());
    if (t.length < 60 || seen.has(t)) return undefined;
    seen.add(t);
    paras.push(t.length > 420 ? t.slice(0, 417).replace(/\s+\S*$/, '') + '…' : t);
    return undefined;
  });
  const headings = [];
  $('h1, h2, h3').each((_, el) => { const t = clean($(el).text()); if (t && t.length < 120 && !headings.includes(t)) headings.push(t); if (headings.length >= 8) return false; return undefined; });
  return {
    title: facts.title || '',
    description: facts.description || '',
    image: facts.image || '',
    site: facts.site || '',
    price: facts.price || '',
    published: facts.published || '',
    headings,
    paragraphs: paras,
    tableCount: $raw('table').length
  };
}

/** Every real table on the page as rows of text (header row first when there is one). */
function pageTables(html, { maxTables = 12, maxRows = 500, maxCols = 30 } = {}) {
  const $ = cheerio.load(html);
  // Style and script text, footnote marks and edit links are not part of what a reader sees in a cell.
  $('style, script, noscript, template, sup.reference, .mw-editsection').remove();
  const out = [];
  $('table').each((_, t) => {
    if (out.length >= maxTables) return false;
    const $t = $(t);
    if (/\b(navbox|vertical-navbox|sidebar|metadata|mbox)/i.test($t.attr('class') || '')) return undefined; // site menus, not data
    if ($t.parents('table').length) return undefined; // nested tables are part of the outer one
    const rows = [];
    $t.find('tr').each((__, tr) => {
      if (rows.length >= maxRows) return false;
      if ($(tr).closest('table')[0] !== t) return undefined;
      const cells = [];
      $(tr).children('th, td').each((___, c) => {
        if (cells.length >= maxCols) return false;
        const span = Math.min(10, parseInt($(c).attr('colspan'), 10) || 1);
        const txt = clean($(c).text());
        cells.push(txt);
        for (let i = 1; i < span; i++) cells.push('');
        return undefined;
      });
      if (cells.some(Boolean)) rows.push(cells);
      return undefined;
    });
    if (rows.length < 2) return undefined;
    const width = Math.max(...rows.map((r) => r.length));
    if (width < 2) return undefined;
    rows.forEach((r) => { while (r.length < width) r.push(''); });
    const firstIsHead = $t.find('tr').first().children('th').length > 0 || $t.find('thead').length > 0;
    const caption = clean($t.find('caption').first().text()) || clean($t.prevAll('h1,h2,h3,h4').first().text()).slice(0, 100);
    out.push({ caption, header: firstIsHead, rows });
    return undefined;
  });
  return out;
}

/**
 * The thing to watch on a page.
 * kind: 'price' (the page's price), 'text' (all readable text), 'css' (what a CSS selector picks).
 * Returns { value, hash, note }.
 */
function watchValue(html, pageUrl, { kind = 'price', selector = '' } = {}) {
  const $raw = cheerio.load(html);
  let value = '';
  let note = '';
  if (kind === 'css') {
    if (!selector) return { value: '', hash: '', note: 'No CSS selector given.' };
    try { value = clean($raw(selector).first().text()); } catch (_) { return { value: '', hash: '', note: 'That CSS selector is not valid.' }; }
    if (!value) note = 'The selector found nothing on the page.';
  } else if (kind === 'price') {
    const $ = cheerio.load(html);
    $(JUNK).remove();
    const facts = autoFacts($raw, pageUrl, clean($('body').text()).slice(0, 20000));
    value = facts.price || (facts.pricesInText || '').split(' · ')[0] || '';
    if (!value) note = 'No price found on the page. Try “Whole page” or a CSS selector.';
  } else {
    const $ = cheerio.load(html);
    $(JUNK).remove();
    value = clean($('main').text() || $('article').text() || $('body').text());
  }
  const hash = value ? crypto.createHash('sha1').update(value).digest('hex').slice(0, 16) : '';
  const shown = kind === 'text' ? (value.length > 160 ? value.slice(0, 157) + '…' : value) : value.slice(0, 200);
  return { value: shown, hash, note, length: value.length };
}

module.exports = { pagePreview, pageTables, watchValue };
