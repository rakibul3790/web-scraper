'use strict';

// Turns a web page (HTML) into:
//  - clean text passages (paragraphs, list items, table rows...) with their section heading
//  - automatic facts (title, description, date, author, price, rating, image) from
//    meta tags and structured data (JSON-LD) that most sites include
//  - values picked by your own site rules (CSS selectors)

const cheerio = require('cheerio');

const JUNK_SELECTORS = [
  'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
  'nav', 'footer', 'header', 'aside', 'form', 'button', 'select', 'input', 'textarea',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]', '[aria-hidden="true"]',
  '[hidden]', '.cookie', '.cookies', '#cookie', '.cookie-banner', '.advert', '.ads', '.ad',
  '.newsletter', '.share', '.social', '.breadcrumb', '.breadcrumbs', '.comments', '#comments',
  '.related', '.sidebar', '#sidebar', '.menu', '.popup', '.modal'
].join(',');

const BLOCK_TAGS = 'p, li, h1, h2, h3, h4, h5, h6, td, th, dd, dt, blockquote, pre, figcaption, summary, caption';

function clean(s) {
  return String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}

function absUrl(u, base) {
  if (!u) return '';
  try { return new URL(u, base).toString(); } catch (_) { return ''; }
}

// ---------- structured data ----------

function parseJsonLd($) {
  const items = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    if (!raw) return;
    let data;
    try { data = JSON.parse(raw.trim()); } catch (_) { return; }
    const stack = Array.isArray(data) ? [...data] : [data];
    while (stack.length) {
      const it = stack.shift();
      if (!it || typeof it !== 'object') continue;
      if (Array.isArray(it)) { stack.push(...it); continue; }
      if (it['@graph']) stack.push(...[].concat(it['@graph']));
      if (it['@type']) items.push(it);
    }
  });
  return items;
}

function typeOf(it) {
  return [].concat(it['@type'] || []).map(String);
}

function nameOf(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map(nameOf).filter(Boolean).join(', ');
  return v.name || '';
}

const PRICE_RE = /(?:৳|tk\.?|bdt|taka|\$|us\$|usd|€|eur|£|gbp|₹|rs\.?|inr)\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:৳|tk\.?|bdt|taka|usd|eur|gbp|inr|টাকা)/gi;

function autoFacts($, pageUrl, textForPrices) {
  const meta = (sel) => clean($(sel).first().attr('content'));
  const ld = parseJsonLd($);
  const facts = {};

  facts.title = meta('meta[property="og:title"]') || clean($('title').first().text()) || clean($('h1').first().text());
  facts.description = meta('meta[name="description"]') || meta('meta[property="og:description"]');
  facts.site = meta('meta[property="og:site_name"]');
  facts.image = absUrl(meta('meta[property="og:image"]'), pageUrl);
  facts.author = meta('meta[name="author"]');
  facts.published =
    meta('meta[property="article:published_time"]') ||
    clean($('time[datetime]').first().attr('datetime'));

  const types = new Set();
  for (const it of ld) {
    const t = typeOf(it);
    t.forEach((x) => types.add(x));
    if (!facts.published && it.datePublished) facts.published = String(it.datePublished);
    if (!facts.author && it.author) facts.author = nameOf(it.author);
    if (t.some((x) => /Product|Offer|Book|SoftwareApplication|Service|Car|Hotel|Course/i.test(x))) {
      const offers = [].concat(it.offers || []);
      for (const o of offers) {
        const price = o && (o.price || o.lowPrice || (o.priceSpecification && o.priceSpecification.price));
        if (price && !facts.price) {
          const cur = o.priceCurrency || (o.priceSpecification && o.priceSpecification.priceCurrency) || '';
          facts.price = (cur ? cur + ' ' : '') + price;
          if (o.availability) facts.availability = String(o.availability).replace(/^https?:\/\/schema\.org\//, '');
        }
      }
      if (it.brand && !facts.brand) facts.brand = nameOf(it.brand);
      if (it.name && !facts.productName) facts.productName = clean(it.name);
    }
    if (it.aggregateRating && !facts.rating) {
      const r = it.aggregateRating;
      facts.rating = r.ratingValue + (r.bestRating ? ' / ' + r.bestRating : '') + (r.reviewCount || r.ratingCount ? ` (${r.reviewCount || r.ratingCount} reviews)` : '');
    }
    if (t.includes('JobPosting')) {
      if (it.hiringOrganization && !facts.company) facts.company = nameOf(it.hiringOrganization);
      if (it.baseSalary && !facts.salary) {
        const v = it.baseSalary.value || {};
        facts.salary = [it.baseSalary.currency, v.value || v.minValue, v.maxValue ? '- ' + v.maxValue : '', v.unitText].filter(Boolean).join(' ');
      }
      if (it.jobLocation && !facts.location) {
        const loc = [].concat(it.jobLocation)[0];
        const a = loc && loc.address;
        facts.location = a ? [a.addressLocality, a.addressRegion, a.addressCountry && nameOf(a.addressCountry)].filter(Boolean).join(', ') : '';
      }
    }
    if (t.includes('Event') && !facts.eventDate && it.startDate) facts.eventDate = String(it.startDate);
    if (t.includes('Recipe') && !facts.cookTime && it.totalTime) facts.cookTime = String(it.totalTime);
  }

  if (!facts.price) {
    const m = meta('meta[property="product:price:amount"]') || clean($('[itemprop="price"]').first().attr('content') || $('[itemprop="price"]').first().text());
    if (m) {
      const cur = meta('meta[property="product:price:currency"]') || clean($('[itemprop="priceCurrency"]').first().attr('content'));
      facts.price = (cur ? cur + ' ' : '') + m;
    }
  }
  // Prices written in the text (first few distinct)
  if (textForPrices) {
    const found = [];
    for (const m of textForPrices.matchAll(PRICE_RE)) {
      const v = clean(m[0]);
      if (!found.includes(v)) found.push(v);
      if (found.length >= 5) break;
    }
    if (found.length) facts.pricesInText = found.join(' · ');
  }
  if (types.size) facts.pageType = [...types].slice(0, 5).join(', ');

  for (const k of Object.keys(facts)) if (!facts[k]) delete facts[k];
  return facts;
}

// ---------- passages ----------

function splitLong(text, max = 550) {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g) || [text];
  const out = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const REF_HEAD = /^(references?|notes?|notes and references|citations|sources|bibliography|further reading|external links|see also|footnotes|referencias|notas|véase también|enlaces externos|bibliografía|einzelnachweise|weblinks|literatur|références|notes et références|liens externes|voir aussi|note|collegamenti esterni|তথ্যসূত্র|বহিঃসংযোগ|আরও দেখুন|টীকা)$/i;

function extractPassages($) {
  const body = $('body').length ? $('body') : $.root();
  // Prefer the main content area when the page marks one and it has enough text.
  let root = body;
  for (const sel of ['article', 'main', '[role="main"]', '#content', '.content', '.post', '.entry-content', '.article-body']) {
    const cand = $(sel).first();
    if (cand.length && clean(cand.text()).length > 400) { root = cand; break; }
  }

  const passages = [];
  const seen = new Set();
  let heading = '';
  // reference lists, footnote marks and navigation boxes are not answers
  root.find('sup.reference, .mw-editsection, .noprint').each((_, el) => { $(el).replaceWith(' '); });
  const NOISE = '.reflist, .references, .mw-references-wrap, .navbox, .catlinks, .refbegin, .sistersitebox, #toc, .toc, ' +
    // Wikipedia picture captions, galleries and maps: labels, not answers
    '.infobox-image, .infobox-caption, .infobox-above, .thumbcaption, .gallerytext, .gallery, .mw-kartographer-container, .locmap, figure[typeof*="mw:File"]';
  root.find(BLOCK_TAGS).each((_, el) => {
    const tag = el.tagName ? el.tagName.toLowerCase() : '';
    if ($(el).closest(NOISE).length) return;
    if (!/^h[1-6]$/.test(tag) && REF_HEAD.test(heading)) return;
    // skip blocks nested in another block we will read anyway (e.g. <p> inside <li>)
    if (tag !== 'td' && tag !== 'th' && $(el).parents(BLOCK_TAGS).length) return;
    let text = clean($(el).text());
    if (/^h[1-6]$/.test(tag)) { heading = text.slice(0, 160); }
    if (text.length < 25 && !/^h[1-6]$/.test(tag)) return;
    if (tag === 'td' || tag === 'th') {
      // read whole table rows once
      const row = $(el).closest('tr');
      if (!row.length) return;
      text = row.children('td,th').map((__, c) => clean($(c).text())).get().filter(Boolean).join(' | ');
      if (text.length < 10) return;
    }
    if (/^[\u2191^]\s/.test(text)) return; // "↑ Smith (2020)…" — a footnote
    for (const part of splitLong(text)) {
      const key = part.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      passages.push({ text: part, section: /^h[1-6]$/.test(tag) ? '' : heading, isHeading: /^h[1-6]$/.test(tag) });
    }
  });

  // Fallback for pages built only with <div>s
  if (passages.filter((p) => !p.isHeading).length < 3) {
    const lines = [];
    root.find('div, span, section').each((_, el) => {
      const $el = $(el);
      if ($el.children('div, section, p, ul, ol, table').length) return;
      const t = clean($el.text());
      if (t.length >= 40) lines.push(t);
    });
    for (const l of lines) {
      for (const part of splitLong(l)) {
        const key = part.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        passages.push({ text: part, section: '', isHeading: false });
      }
    }
  }
  return passages.slice(0, 1500);
}

// ---------- your site rules ----------

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return ''; }
}

/** Find the rule for a URL: exact host first, then parent domains. */
function findRule(url, rules) {
  if (!rules) return null;
  const host = hostOf(url);
  const keys = Object.keys(rules);
  const norm = (k) => k.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  let best = null;
  for (const k of keys) {
    const d = norm(k);
    if (!d) continue;
    if (host === d || host.endsWith('.' + d)) {
      if (!best || d.length > norm(best).length) best = k;
    }
  }
  return best ? { domain: norm(best), ...rules[best] } : null;
}

function pickValue($, $scope, field, pageUrl) {
  let nodes;
  try { nodes = $scope.find(field.selector); } catch (e) { return { error: 'Bad selector: ' + field.selector }; }
  if (!nodes.length && $scope.is && field.selector) {
    try { if ($scope.is(field.selector)) nodes = $scope; } catch (_) { /* ignore */ }
  }
  const read = (n) => {
    const $n = $(n);
    let v;
    if (field.attr) v = $n.attr(field.attr);
    else v = $n.text();
    v = clean(v);
    if (v && field.attr && /^(href|src|data-src|srcset)$/i.test(field.attr)) v = absUrl(v.split(/\s+/)[0], pageUrl);
    return v;
  };
  if (field.all) return nodes.map((_, n) => read(n)).get().filter(Boolean).slice(0, 50);
  return nodes.length ? read(nodes[0]) : '';
}

/**
 * Apply a rule to a page.
 * rule = { listSelector?: string, fields: [{ name, selector, attr?, all? }] }
 * Returns { fields: {name: value}, items: [{name: value}] }
 */
function applyRule($, rule, pageUrl) {
  const fields = Array.isArray(rule.fields) ? rule.fields.filter((f) => f && f.name && f.selector) : [];
  const out = { fields: {}, items: [], errors: [] };
  if (rule.listSelector) {
    let items;
    try { items = $(rule.listSelector); } catch (e) { out.errors.push('Bad list selector: ' + rule.listSelector); items = []; }
    items.each((i, el) => {
      if (i >= 200) return false;
      const row = {};
      for (const f of fields) {
        const v = pickValue($, $(el), f, pageUrl);
        if (v && v.error) { out.errors.push(v.error); continue; }
        row[f.name] = v;
      }
      if (Object.values(row).some((v) => (Array.isArray(v) ? v.length : v))) out.items.push(row);
    });
  } else {
    for (const f of fields) {
      const v = pickValue($, $.root(), f, pageUrl);
      if (v && v.error) { out.errors.push(v.error); continue; }
      out.fields[f.name] = v;
    }
  }
  out.errors = [...new Set(out.errors)];
  return out;
}

// ---------- selector suggestions (helps you build a rule) ----------

const HINT_RE = /(price|amount|cost|fee|title|name|heading|headline|date|time|author|byline|rating|stars|review|brand|model|spec|location|address|salary|company|summary|desc|stock|availability|category|tag|sku|size|color|colour)/i;

function cssEscape(s) {
  return String(s).replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function selectorFor($, el) {
  const tag = el.tagName.toLowerCase();
  const id = $(el).attr('id');
  if (id && /^[a-zA-Z][\w-]*$/.test(id) && !/\d{3,}/.test(id)) return '#' + id;
  const itemprop = $(el).attr('itemprop');
  if (itemprop) return `[itemprop="${itemprop}"]`;
  const classes = String($(el).attr('class') || '').split(/\s+/).filter((c) => c && !/\d{3,}|^(active|selected|open|show|hidden|js-)/.test(c));
  if (classes.length) return tag + '.' + classes.slice(0, 2).map(cssEscape).join('.');
  return tag;
}

function suggestSelectors(html, pageUrl) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg').remove();
  const map = new Map();
  const add = (sel, sample, why) => {
    if (!sample || map.has(sel)) return;
    let count = 1;
    try { count = $(sel).length; } catch (_) { return; }
    map.set(sel, { selector: sel, sample: sample.slice(0, 140), why, count });
  };
  const spaced = (el) => clean($(el).find('*').addBack().contents().filter((_, n) => n.type === 'text').map((_, n) => n.data).get().join(' '));
  $('h1, h2').slice(0, 6).each((_, el) => add(selectorFor($, el), clean($(el).text()), 'heading'));
  $('[class], [id], [itemprop]').each((_, el) => {
    const $el = $(el);
    const label = [$el.attr('class'), $el.attr('id'), $el.attr('itemprop')].filter(Boolean).join(' ');
    const m = label.match(HINT_RE);
    if (!m) return;
    const t = spaced(el);
    if (t.length < 1 || t.length > 200) return;
    if ($el.children().length > 6) return;
    add(selectorFor($, el), t, m[1].toLowerCase());
  });
  // repeated cards → good "list selectors" for listing pages
  const classCount = new Map();
  $('[class]').each((_, el) => {
    const $el = $(el);
    if (!$el.find('a').length) return;
    const len = clean($el.text()).length;
    if (len < 8 || len > 1500) return;
    const sel = selectorFor($, el);
    if (sel.indexOf('.') < 0) return;
    const c = classCount.get(sel) || { selector: sel, count: 0, sample: spaced(el).slice(0, 140) };
    c.count++;
    classCount.set(sel, c);
  });
  const lists = [...classCount.values()].filter((c) => c.count >= 4 && c.count <= 200).sort((a, b) => b.count - a.count).slice(0, 8);
  const fields = [...map.values()].sort((a, b) => (a.why === 'heading' ? -1 : 0) - (b.why === 'heading' ? -1 : 0) || a.count - b.count).slice(0, 40);
  return { fields, lists, facts: autoFacts(cheerio.load(html), pageUrl, '') };
}

// ---------- point and pick: the page as a list of parts you can tap ----------

const PICK_SKIP = 'script, style, noscript, template, svg, canvas, iframe, object, embed, form, select, input, textarea, button, [aria-hidden="true"], [hidden]';
const LEAF_BLOCKS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'dd', 'dt', 'blockquote', 'figcaption', 'caption', 'label', 'time', 'strong', 'b', 'em', 'small', 'span', 'a', 'div', 'del', 'ins', 'price', 'cite', 'code']);
const HAS_BLOCK_KIDS = 'p, li, h1, h2, h3, h4, h5, h6, td, th, div, ul, ol, table, section, article, dl';

/** A selector that is unique enough for one part, using the nearest parent with a class or id. */
function pathSelector($, el) {
  const own = selectorFor($, el);
  try { if ($(own).length <= 3 && own !== el.tagName.toLowerCase()) return own; } catch (_) { /* fall through */ }
  let p = $(el).parent();
  for (let i = 0; i < 4 && p.length && p[0].tagName && p[0].tagName !== 'body'; i++, p = p.parent()) {
    const ps = selectorFor($, p[0]);
    if (ps !== p[0].tagName.toLowerCase()) {
      const sel = ps + ' ' + own;
      try { if ($(sel).length) return sel; } catch (_) { /* keep looking */ }
    }
  }
  return own;
}

/**
 * The page in reading order as tappable parts: headings, text, prices, links, pictures.
 * Each part has a selector and how many parts on the page share it, and, when it
 * sits inside a repeating card (a product list), the card selector too.
 */
function pageBlocks(html, pageUrl) {
  const $ = cheerio.load(html);
  $(PICK_SKIP).remove();
  const lists = suggestSelectors(html, pageUrl).lists.map((l) => l.selector);
  const out = [];
  const seenText = new Set();
  $('body *').each((_, el) => {
    if (out.length >= 350) return false;
    const tag = el.tagName.toLowerCase();
    const $el = $(el);
    if (tag === 'img') {
      const src = absUrl($el.attr('data-src') || $el.attr('src'), pageUrl);
      const w = parseInt($el.attr('width'), 10);
      if (!src || /^data:/.test(src) || (w && w < 60)) return;
      out.push({ tag, text: clean($el.attr('alt')) || 'Picture', img: src, attr: $el.attr('data-src') ? 'data-src' : 'src' });
      out[out.length - 1].el = el;
      return;
    }
    if (!LEAF_BLOCKS.has(tag)) return;
    if ($el.find(HAS_BLOCK_KIDS).length) return;
    const text = clean($el.text());
    if (text.length < 2 || text.length > 220) return;
    // a wrapper (<li>, <h3>) around a single link with the same words: keep the link, which also has its address
    if (tag !== 'a') {
      const links = $el.find('a');
      if (links.length === 1 && clean(links.first().text()) === text) return;
    }
    // the same words as a part inside it or around it: keep only one
    const key = text + '|' + (tag === 'a' ? 'a' : '');
    if (seenText.has(key)) return;
    seenText.add(key);
    const item = { tag, text };
    if (tag === 'a') item.href = absUrl($el.attr('href'), pageUrl);
    if (PRICE_RE.test(text)) item.price = true;
    PRICE_RE.lastIndex = 0;
    item.el = el;
    out.push(item);
  });
  return out.map((b, i) => {
    const sel = pathSelector($, b.el);
    let count = 1;
    try { count = $(sel).length; } catch (_) { /* odd selector */ }
    const r = { i, tag: b.tag, text: b.text.slice(0, 200), sel, count };
    if (b.href) r.href = b.href;
    if (b.img) { r.img = b.img; r.attr = b.attr; }
    if (b.price) r.price = true;
    for (const ls of lists) {
      let card;
      try { card = $(b.el).closest(ls); } catch (_) { continue; }
      if (card.length) {
        const rel = selectorFor($, b.el);
        let n = 0;
        try { n = $(ls).filter((_, c) => $(c).find(rel).length > 0).length; } catch (_) { n = 0; }
        if (n >= 2) { r.list = ls; r.rel = rel; r.listCount = n; }
        break;
      }
    }
    return r;
  });
}

// ---------- main entry ----------

function extractPage(html, pageUrl, rules) {
  const $raw = cheerio.load(html);
  // Facts and rules run on the untouched page (rules may target header/footer parts too).
  const rule = findRule(pageUrl, rules);
  const ruleResult = rule ? applyRule($raw, rule, pageUrl) : null;

  const $ = cheerio.load(html);
  $(JUNK_SELECTORS).remove();
  const passages = extractPassages($);
  const allText = passages.map((p) => p.text).join('\n');
  const facts = autoFacts($raw, pageUrl, allText);
  const lang = clean($raw('html').attr('lang'));
  return { facts, passages, rule: rule ? { domain: rule.domain, ...ruleResult } : null, lang, textLength: allText.length };
}

module.exports = { extractPage, applyRule, findRule, suggestSelectors, pageBlocks, autoFacts, parseJsonLd, hostOf, clean };
