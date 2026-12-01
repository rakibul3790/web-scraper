# Web Scraper

Type what you want to find. It searches the web, opens the pages, and brings back the parts that match — with a short answer, the matching paragraphs, a details table and a link to every source.

No AI and no paid API. It is plain code: a free web search, a page reader, and keyword ranking (BM25, the method classic search engines are built on).

## What it can do

- **Search in plain words** — e.g. `Galaxy S24 Ultra price in Bangladesh`.
- **Quick answer** — the best real sentences from the pages, each with its source. Nothing is invented.
- **Automatic details** — price, brand, rating, date, author, company, salary, location… read from the structured data most sites include.
- **Only these sites** — limit the search to sites you trust.
- **Must include / Leave out** — drop pages that miss your key words or contain words you don't want.
- **Read these links** — paste pages you already know and skip the search.
- **Site rules (teach it a site)** — paste one page from a site, click the parts you want (title, price, date…), save. Every later result from that site shows exactly those parts in a table. Works for list pages too (one row per product, job, post…).
- **Download** results as CSV or JSON. Export / import your rules.
- **Polite** — it respects robots.txt, reads a limited number of pages, and tells you when a site blocks it.
- Works for English and Bangla text. Light and dark theme. Works on phone and computer.

## How to ask so it finds the right thing

The scraper keeps the sentences that contain **your words**, so write the words the answer itself would contain.

1. **Name the thing, then the detail you want.** `Galaxy S24 Ultra battery capacity mAh` works; `tell me about the phone` does not.
2. **Use the answer's words.** For a price add `price` and the currency (`BDT`, `Taka`). For a date add `date`, `released`, `deadline`. For a guide add `how to` or `steps`.
3. **Narrow it when results drift.** Put trusted sites in *Only these sites*, a key word in *Must include*, unwanted words in *Leave out*.
4. **For sites you use often, add a rule** (Site rules tab) so it picks exact fields every time.

### বাংলায় ছোট গাইড

- যা খুঁজবে সেটার নাম + কোন তথ্য চাও, দুটোই লেখো: `Galaxy S24 Ultra price BDT`।
- উত্তরের ভেতরে যে শব্দগুলো থাকবে সেগুলোই লেখো (দাম চাইলে `price`, তারিখ চাইলে `date`)।
- ভুল দিকে গেলে *Only these sites*-এ বিশ্বস্ত সাইট দাও, *Must include*-এ জরুরি শব্দ দাও।
- যে সাইট বারবার লাগে, *Site rules*-এ একবার শিখিয়ে দাও — এরপর থেকে ওই সাইটের ঠিক অংশগুলো টেবিলে আসবে।

## Put it online on Vercel (free)

1. On vercel.com: **Add New → Project → Import** this GitHub repo.
2. Leave every setting as it is and press **Deploy**. No build step, no database.
3. Optional but recommended: in the project's **Settings → Environment Variables**, add `ACCESS_KEY` with any password, then redeploy. Open the site, press ⚙ and type the same key. Without it, anyone who finds the link can use your scraper.

Searches run on Vercel, not on GitHub Actions, so they use no Actions minutes. This repo has no GitHub workflows.

## Run it on your computer

```
npm install
npm start
```

Then open http://localhost:3000

## Tests

```
npm test
```

The tests use a small fake internet in `test/fixtures`, so they need no network.

## Good to know

- It asks several free search engines at once (DuckDuckGo, Bing, Yahoo, Mojeek, Marginalia, Wikipedia) and keeps only results that fit your words. Most big engines block cloud servers like Vercel, so online the results come mainly from Marginalia and Wikipedia, which are small. Running it on your own computer (`npm start`) usually gets the big engines too. You can also paste links in *Read these links*.
- Sites that only show their content with JavaScript may come back empty.
- Some sites block automatic reading; the result list says so for each page.
- Rules are saved in your browser. Use *Export* to keep a copy or move them to another device.

## Project layout

```
public/        the web page (index.html, app.js, style.css)
api/search.js  POST /api/search  — search + read pages + rank
api/inspect.js POST /api/inspect — look at one page, suggest parts for a rule, test a rule
lib/search.js  free web search (several engines at once, junk filtered out)
lib/extract.js page reader: clean text, automatic details, site rules, suggestions
lib/rank.js    keyword ranking and the extractive summary
lib/robots.js  robots.txt check
lib/scrape.js  puts it all together
server.js      local server for npm start
```
