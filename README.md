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

## Videos, links, voice and translation

- **Videos:** ask for a video ("Sajek Valley travel video"). It looks on Dailymotion, Wikimedia Commons, YouTube and in ordinary web pages (embedded YouTube, Vimeo and Dailymotion players), and mixes the sources so you get links from more than one place.
- **YouTube only:** put "YouTube" (or "ইউটিউব") in the request and you get YouTube videos only.
- **Links:** ask for links ("pdf links for class 10 math"), or open Advanced and paste a page under "Read these links". It lists every link on the pages, sorted into PDF, document, image, video, audio, download and page, with a filter for each type.
- **Advanced:** hidden until you press it. How many results (Auto gives about 10, at least 4–5 when it can), which video sources, video length, upload date, language, link type, sites, must-include / leave-out words and voice settings. Your choices are remembered in the browser.
- **Voice:** press the microphone (Chrome or Edge). Pick Bangla or English in Advanced. It can search as soon as you stop speaking.
- **Auto-translate:** switch it on and pick Bangla → English or English → Bangla. What you type or say is translated before the search. Chrome translates on your own device for free; other browsers use the free MyMemory service (about 5,000 characters a day).

**On Vercel vs your computer:** big search engines usually block cloud servers, so on Vercel YouTube results can come back empty while Dailymotion and Wikimedia Commons still work. On your own computer (`npm start`) YouTube usually works too. For YouTube on Vercel, add a free `YOUTUBE_API_KEY` (Google Cloud → YouTube Data API v3) in the Vercel project's environment variables; it is optional.

## Chat, Teach, Memory and Settings

- **Chat:** type in the big box and press Enter (Shift + Enter for a new line). Pick Auto, Answers, Videos or Links from the mode button. Each search stays in the chat, so you can ask again below. Recent chats are in the side bar; the ⋯ next to a chat renames, pins or deletes it.
- **Voice:** the mic only types what you say into the box. It searches by itself only if you switch on *Search as soon as I stop talking* in Settings → Voice & translate.
- **Teach:** make rules like “when I say *phone price*, search only gsmarena.com and daraz.com.bd”. Use `{rest}` for the other words you said. *Try it* shows which rule would run.
- **Memory** (Settings → Memory): favourite sites (shown first), sites to hide, words to always leave out, your place (added to price and shop searches), shortcuts like `s24 = Samsung Galaxy S24 Ultra`, and notes. You can add, edit, switch off and delete each one.
- **Settings:** theme, text size, animations, search defaults, video sources, translation, site rules, data export and import.
- Everything is kept in your browser (localStorage). Nothing goes to a database. Use Settings → Data & privacy → Export to keep a copy.

## Saved, Watch, preview and more

- **Profile:** the button at the bottom of the side bar. Add your name and a picture, pick Bangla or English as your language, install the app, or export all your data. Theme and colour are in Settings → General.
- **Saved:** press the star on an answer, a video, a link or a source to keep it. Open them from *Saved* in the side bar.
- **Watch:** follow a price, a part of a page (CSS selector) or the whole page. It looks again each time you open the site, at most once an hour, and shows what changed.
- **Share and copy:** under an answer. Share sends the answer with a link that puts the same search in the box.
- **Link preview:** tap a link in an answer to see the page inside the app, with a button to open the site. Switch it off in Settings → General.
- **Tables:** the preview's *Tables* tab pulls every table on a page; download each one as CSV or Excel, or all of them in one Excel file.
- **Shortcuts:** type `/` in the box. `/video`, `/answers`, `/links`, `/auto` change the mode (`/video sajek valley` searches videos right away). `/table <link>`, `/preview <link>` and `/watch <link>` work on one page. `/saved`, `/teach`, `/settings` open those pages.
- **Install on a phone:** in Chrome, open the ⋮ menu and tap *Install app* (or Profile → Install app). On iPhone, tap Share, then *Add to Home Screen*.

## Name search (only results about one person)

- **Name tags:** start typing a name and tap a suggestion (`+ Lionel Messi`). Results must then be about that name; tap × on the tag to remove it. You can also type names in Options → *Only results about these names*.
- **Exact name:** the target button next to Options. With it on, a page or video counts only when the name's words stand together, in order (“Lionel Messi”), not scattered (“Lionel Scaloni … Messi”). With no tag pinned, the name is taken from the capitalised words you typed.
- **Spelling-tolerant:** small slips, accents and Bangla spellings still match (`Mesi`, `Mbappe`, `মেসি` → Messi).
- **Leave words out:** type `-word` in the box (`messi goals -ronaldo`), or use Options → *Leave out*.
- **Match score:** each source, video and link shows how well it fits (e.g. *92% match*); weak matches go to the bottom.
- **Videos:** a video is kept only when its own title or description names the person.
- **Sites and date:** *Only these sites* and *Block these sites* work for answers, videos and links. *Date* (today, this week, this month, this year) asks the search engines for recent pages and drops pages dated earlier.
- **Dropped line:** above each result, one line says how many results were dropped and why.

## Watch online, news, pictures, compare and more

- **Watch online:** type a show and an episode, like `Naruto Shippuden episode 112` or `নারুটো শিপুডেন ১১২ নাম্বার এপিসোড`. It finds pages for that exact episode, checks each page for a video player, marks official sites, leaves out other episodes, and adds videos that name the episode.
- **Profile card:** searching a person, team, place or thing shows a short card from Wikipedia with a picture and key facts.
- **Compare:** `Messi vs Ronaldo` or `মেসি বনাম রোনালদো` shows both side by side with a table of facts.
- **News:** `Bangladesh cricket news` or `আজকের খবর` lists the latest stories in Bangla and English, newest first, with the same story from several papers grouped.
- **Pictures:** `Sajek Valley photos` shows a picture grid with a download button and the licence for each.
- **Trust marks:** well-known sites (Wikipedia, big newspapers, official .gov and .edu sites) get a shield, and the same sentence from several sites is shown once with "also on".
- **Export:** every result can be saved as Excel (every table in one file), CSV, PDF (through the print window) or JSON.
- **Bulk search:** many searches or links, one per line, run two at a time into one Excel, CSV or PDF file.
- **Refine in the chat:** after a search type `only 2025`, `newest first`, `only youtube`, `without pinterest`, `top 5` or `শুধু ২০২৫`. It filters the last results without searching again.
- **Price history:** a watched price draws a small graph with the low, the high and the change.
- **Pick parts on a page:** in Settings, Site rules, open a page and tap the parts you want (name, price…). Later searches take only those parts from that site.
- **Options:** the options sheet has sections, a back button, and the phone's back button closes it.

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
- Chats, memory, taught rules and site rules are saved in your browser. Use *Export* in Settings to keep a copy or move them to another device.

## Project layout

```
public/        the web page: index.html, css/app.css, js/ (app, chat, teach, settings, results, library, preview, xlsx, voice, core, icons), manifest and sw.js for installing
api/status.js  GET /api/status — tells the page if a YouTube key or access key is set
api/page.js    POST /api/page — one page: preview, tables, or a value to watch
api/search.js  POST /api/search  — search + read pages + rank
api/inspect.js POST /api/inspect — look at one page, suggest parts for a rule, test a rule
lib/search.js  free web search (several engines at once, junk filtered out)
lib/extract.js page reader: clean text, automatic details, site rules, suggestions
lib/rank.js    keyword ranking and the extractive summary
lib/robots.js  robots.txt check
lib/page.js    preview, tables and watch values for one page
lib/scrape.js  puts it all together
server.js      local server for npm start
```
