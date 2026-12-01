# TikTok Scraper Actor

An Apify actor that scrapes TikTok data using session cookies and network interception. No DOM parsing required — data is captured directly from TikTok's internal API.

## Features

- **Network Interception**: Captures responses from TikTok's API endpoints without parsing HTML
- **Session Cookie Support**: Accepts cookies in multiple formats (raw header, JSON array, Netscape cookies.txt)
- **Multiple Modes**: Search, hashtag, and profile scraping
- **Efficient Resource Usage**: Blocks heavy resources (images, media, fonts) while keeping CSS for proper scroll behavior
- **Anti-Bot Handling**: Captcha detection, exponential backoff, and session rotation
- **Deduplication**: Automatic deduplication by item ID
- **Flexible Output**: Compat (Threads-style), native (full TikTok data), or both

## Input

The Console form only shows the fields that actually drive what gets
scraped — everything else is either config (cookies, proxy, output shape) or
a filter:

- **`hashtags`** — the field `red-pharmatiq-api` actually sends brand
  keywords in. Runs each as a **real TikTok keyword search** (leading `#`
  stripped) rather than clockworks' hashtag/challenge OR-match — that's the
  whole point of using this actor instead of clockworks.
- **`profiles`** — usernames to scrape as profile feeds (the account's
  latest posts plus the account's own data). Used by `red-pharmatiq-api`'s
  `POST /api/scrape/tiktok/profile`. See
  [Profile analysis data](#profile-analysis-data) below.
- **`basketPostsOnly`** — off by default. A switch for `profiles` and
  `hashtags`: keep only posts with a TikTok Shop yellow basket (keranjang
  kuning). It does nothing for `postUrls`, which name the exact posts wanted.
  A post without a basket is skipped and never counted. While it is on,
  `basketScanLimit` (default 15) is how many basket posts to collect per
  account or keyword, and `resultsPerPage` is ignored for those jobs. A
  profile returns its newest basket posts by `createTime`: pinned posts sit
  at the top of the feed regardless of age, so they are kept only when they
  are among the newest. Keyword results keep TikTok's order. Scrolling ends
  when the limit is reached or the feed runs out, so an account or keyword
  with few basket posts returns fewer than `basketScanLimit`. Output is
  otherwise unchanged; per job, `BASKET_SCANS` in the key-value store records
  posts looked at, skipped without basket, returned and why it stopped.
  Enrichment and comments only run on the basket posts kept.
- **`postUrls`** — direct TikTok post URLs, scraped one-by-one (no
  search/scroll) to refresh a specific post's current metrics. See
  [Scraping by post URL](#scraping-by-post-url-bulk-metric-refresh) below.

All three are queued together (not either/or) when more than one is
non-empty.

<details>
<summary>Legacy/advanced fields (hidden from the Console form, still accepted if sent programmatically)</summary>

`mode` + `queries` (this actor's original fields, used only when
`profiles`/`hashtags`/`searchQueries` are all empty), `searchQueries` (same as
`hashtags` but without the `#` stripped — `red-pharmatiq-api` doesn't use
this one), and `maxItems` (alias for `resultsPerPage`, same effect). Left out
of `INPUT_SCHEMA.json` to keep the form focused on what's actually used, but
`src/main.js` still reads them if present.

</details>

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `profiles` | array | `[]` | Usernames to scrape as profile feeds — latest `resultsPerPage` posts per account, plus an `authorProfile` snapshot |
| `basketPostsOnly` | boolean | `false` | `profiles` and `hashtags` only (not `postUrls`): keep only yellow-basket posts; `basketScanLimit` replaces `resultsPerPage` for those jobs |
| `basketScanLimit` | integer | `15` | `basketPostsOnly` only: how many basket posts to collect per account or keyword (non-basket posts are not counted) |
| `hashtags` | array | `[]` | Keywords — run as real keyword search (leading `#` stripped), not hashtag OR-match. What `red-pharmatiq-api` sends |
| `postUrls` | array | `[]` | Direct post URLs to re-scrape individually, one job each — see below |
| `resultsPerPage` | integer | `150` | Max items scraped per `hashtags`/`profiles` entry (not used by `postUrls` — always exactly 1 per URL) |
| `sessionCookies` | string | `""` | Session cookies (raw header, JSON, or cookies.txt) |
| `cookiePool` | array | `[]` | Multiple cookie sets for rotation |
| `sortBy` | string | `relevance` | Sort order: `relevance` or `latest` |
| `publishedWithin` | string | `all` | Server-side time filter: `all`, `1d`, `7d`, `30d`, `90d`, `180d` |
| `dateFrom` | string | `""` | Keep posts published on/after this date, in WIB (UTC+7): `YYYY-MM-DD` or ISO datetime (WIB unless it has `Z`/an offset). Client-side, all modes |
| `dateTo` | string | `""` | Keep posts published on/before this date (inclusive, through 23:59 WIB for `YYYY-MM-DD`). Client-side, all modes |
| `language` | string | `""` | ISO language code to scope search results. Empty by default — `red-pharmatiq-api`'s ingestion pipeline already filters to id/en downstream, so the scrape itself doesn't need to narrow by language |
| `includeComments` | boolean | `false` | Fetch top-level comments of each job's first `commentVideosLimit` posts (that have comments) |
| `commentsPerPost` | integer | *(unset, falls back to 20)* | Max comments per post when `includeComments` is on |
| `commentVideosLimit` | integer | *(unset, falls back to 10)* | How many posts per job get their comments fetched |
| `enrichPostDetails` | boolean | `false` | Open each post's own page for the page-only fields (`contentCategories`, `locationCreated`, moderation warnings). One extra page load per post |
| `postCountries` | string[] | `[]` | Keep only posts made in these countries (ISO codes, e.g. `["ID"]`); posts made elsewhere are dropped before the dataset. The country is page-only data, so this also switches on `enrichPostDetails` (one extra fetch per post, ~2 s). Posts outside `dateFrom`/`dateTo` are dropped first, so set a date range to keep it cheap |
| `keepUnknownPostCountry` | boolean | `true` | With `postCountries`: keep posts whose country could not be read (page fetch failed) instead of dropping them |
| `extractGeo` | boolean | `false` | Add a `geo` block to every item and `region`/`geo` to `authorProfile` (see [Geo data](#geo-data)). Switches on `enrichPostDetails` and `includeAuthorProfiles` |
| `geoDebug` | boolean | `false` | With `extractGeo`: return `geo.debug` (every lat/lng pair and place-like field found in the raw TikTok data, plus a probe of the tagged place's page). Research only |
| `includeReplies` | boolean | `false` | With `includeComments`, also fetch the replies under each comment (nested in `comments[].replies`) |
| `repliesPerComment` | integer | *(unset, falls back to 10)* | Max replies per comment when `includeReplies` is on |
| `includeAuthorProfiles` | boolean | `false` | Attach each author's `authorProfile` snapshot to search and post-URL items too (profile jobs always have it). One profile fetch per unique author |
| `downloadMedia` | boolean | `false` | Download media to KV store |
| `outputSchema` | string | `clockworks` | Output format: `clockworks` (default), `compat`, `native`, `both`, or `synapse-formatted` |
| `proxyCountryCode` | string | `""` | The only proxy field this actor uses, and opt-in: empty (or `None`) means **no proxy at all** (Apify Cloud or local alike). Set it (e.g. `ID`) to enable the RESIDENTIAL proxy group for that exit country |
| `downloadSubtitlesOptions` | string | `NO_SUBTITLES` | clockworks-compatible. `DOWNLOAD_SUBTITLES` fetches TikTok's native closed captions and re-hosts them in this run's key-value store |
| `scrapeRelatedSearchWords` | boolean | `false` | clockworks-compatible. Adds TikTok's keyword suggestions for the query to every result as `relatedSearchWords` (search mode only) — see note below |
| `relatedDebug` | boolean | `false` | With `scrapeRelatedSearchWords`: saves the search page HTML, screenshot and network calls to the key-value store (`RELATED_<query>_*`) for debugging |

**`scrapeRelatedSearchWords` note**: the words are TikTok's search suggestions for
the keyword (what the search box offers: `/api/search/general/preview/` ->
`sug_list`, ~8 per keyword, verified live 2026-11-18, works without proxy). They belong to the
*keyword*, so every video found by one search job carries the same list. The
"Others also searched for" aside on the page (`AsideRelatedSearchContainer`) is
rendered empty, and the old caption-link selector only returned hashtags that are already
in each caption, so neither is used any more. Rare keywords can come back with an empty list.

### Cookie Format

Cookies can be provided in any of these formats:

1. **Raw Cookie header** (copy from browser DevTools):
   ```
   sessionid=abc123; sessionid_ss=abc123; sid_tt=xyz789; sid_guard=xyz789; msToken=...
   ```

2. **JSON array** (EditThisCookie/Playwright format):
   ```json
   [{"name": "sessionid", "value": "abc123", "domain": ".tiktok.com"}, ...]
   ```

3. **Netscape cookies.txt**:
   ```
   # Netscape HTTP Cookie File
   .tiktok.com	TRUE	/	TRUE	1234567890	sessionid	abc123
   ```

### Required Cookies

At minimum, these cookies must be present:
- `sessionid`
- `sessionid_ss`
- `sid_tt`
- `sid_guard`

Additional cookies that improve results:
- `ttwid`, `msToken`, `tt-target-idc`, `uid_tt`

### Cookies for clockworks-compatible callers (no `sessionCookies` in the payload)

`red-pharmatiq-api`'s payloads are built to match clockworks/tiktok-scraper's
input shape (`hashtags`/`searchQueries`/`profiles`/`resultsPerPage`/
`proxyCountryCode`/`downloadSubtitlesOptions`) and never include
`sessionCookies` or `cookiePool` — clockworks handles its own auth, so the
backend was never written to send a cookie. This actor needs one, so when
both are absent from the input it falls back to Actor-level environment
variables:

- `TIKTOK_SESSION_COOKIES` — same formats as the `sessionCookies` input field
- `TIKTOK_COOKIE_POOL` — a JSON array string, same shape as `cookiePool`

Set these in **Apify Console → Actor → Source tab → Environment variables**
(a section near the code editor/build button — not under Settings), marked
**Secret** so they're encrypted and hidden from logs/run details. Do **not**
put a real cookie in `INPUT_SCHEMA.json`'s `default` or in `input.json` —
either would commit a live session credential to this repo's git history.

## Scraping by post URL (bulk metric refresh)

`postUrls` scrapes specific TikTok posts directly (`https://www.tiktok.com/@user/video/<id>`)
instead of searching — one job per URL, no scrolling, exactly one item back
per URL. Meant for refreshing metrics (views/likes/shares/comments/etc.) of
posts that already exist somewhere downstream (e.g. the dashboard), keyed by
the `id`/`webVideoUrl` already in the `clockworks` output.

**Scale.** TikTok has no bulk "get many posts' stats in one call" — each URL
costs one real page visit (roughly 3-8s). This actor runs a modest
concurrency ceiling (5 pages at once — see `maxConcurrency` in
`src/main.js`) so a few thousand URLs are practical in one run, but tens of
thousands will take hours even so. Two things to manage from the caller side:

- **Batch size**: split very large URL lists across multiple runs rather
  than one giant run. Smaller batches finish (and fail, if something goes
  wrong) faster, and a stuck run doesn't hold up the whole backlog.
- **Run timeout**: this actor's own `defaultRunOptions.timeoutSecs`
  (`.actor/actor.json`) is 30 minutes, sized for keyword-search jobs — a
  large `postUrls` batch needs longer. Pass a bigger `timeout` when starting
  the run via the Apify API (`POST /v2/acts/{actorId}/runs?timeout=<seconds>`),
  or set it in Console's Run Options for a manual run, rather than raising
  the shared actor-wide default for every use case.

**Endpoint-name caveat.** Single-post scraping relies on TikTok's own video
page hydration call, best-known today as `/api/item_detail/`
(`src/normalize/itemDetail.js`) — not independently re-verified live in this
session, same as the subtitle field caveat above. If it's wrong, a `postUrls`
job finishes with 0 items and logs the actual `/api/...` URLs seen during
that page load, so the real endpoint can be spotted and fixed quickly. Test
with a couple of known URLs before trusting this at scale.

## Output Schema

Each item in the dataset includes:

```json
{
  "post_id": "7123456789012345678",
  "shortcode": "7123456789012345678",
  "post_url": "https://www.tiktok.com/@username/video/7123456789012345678",
  "text": "Video caption text...",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "user": {
    "user_id": "1234567890",
    "username": "username",
    "full_name": "Display Name",
    "profile_url": "https://www.tiktok.com/@username",
    "profile_pic_url": "https://p16-sign.tiktokcdn.com/...",
    "is_verified": true,
    "follower_count": 100000
  },
  "likes": 50000,
  "replies": 1200,
  "reposts": 500,
  "quotes": null,
  "reshares": 3000,
  "views": 500000,
  "images": [],
  "videos": [{"url": "https://v16-webapp.tiktok.com/...", "duration": 30}],
  "is_reply": false,
  "source": "api",
  "hashtags": [{"id": "123", "name": "fyp"}],
  "mentions": [],
  "music": {"id": "123", "title": "Original Sound", "author": "Creator", "is_original": true},
  "video_duration": 30,
  "video_width": 1080,
  "video_height": 1920,
  "is_ad": false,
  "region": "US",
  "engagement_rate": 10.5
}
```

### `clockworks` Output Schema (drop-in replacement mode, default)

This is the default output — no input field needs to be set. It emits the
same field names `clockworks/tiktok-scraper` produces (including the post
thumbnail at `videoMeta.coverUrl` and the poster's profile photo at
`authorMeta.avatar`), so `red-pharmatiq-api` (unmodified) keeps working. It's
the default specifically because `red-pharmatiq-api`'s payloads never set
`outputSchema` — pass `outputSchema: "compat"` explicitly if you want the
legacy Threads-style shape instead:

```json
{
  "id": "7123456789012345678",
  "text": "Video caption text...",
  "createTime": 1705315800,
  "createTimeISO": "2024-01-15T10:30:00.000Z",
  "webVideoUrl": "https://www.tiktok.com/@username/video/7123456789012345678",
  "diggCount": 50000,
  "shareCount": 3000,
  "playCount": 500000,
  "collectCount": 1200,
  "commentCount": 1200,
  "repostCount": 500,
  "isAd": false,
  "hasTikTokShopProduct": false,
  "creatorType": "content_creator",
  "hashtags": [{"name": "fyp"}],
  "authorMeta": {
    "name": "username",
    "nickName": "Display Name",
    "avatar": "https://p16-sign.tiktokcdn.com/...",
    "profileUrl": "https://www.tiktok.com/@username",
    "id": 1234567890,
    "verified": true,
    "fans": 100000
  },
  "videoMeta": {
    "coverUrl": "https://...",
    "downloadAddr": "https://...",
    "subtitleLinks": [
      {"downloadLink": "https://api.apify.com/v2/key-value-stores/.../records/subtitle_7123.../0", "language": "eng-US"}
    ]
  },
  "textLanguage": "en",
  "input": "asthinforce"
}
```

`hasTikTokShopProduct` is `true` when the post carries a TikTok Shop product
link ("keranjang kuning"), and `creatorType` is then `affiliate`; otherwise
`content_creator`. It's read from TikTok's own `isECVideo` flag (post pages)
and anchor type 33 (both post and search pages). Checked against clockworks'
`hasTikTokShopProduct` on 46 labelled posts (21 Shop, 25 regular, all
matched); on search pages, the anchor-33 posts were exactly the ones with no
video link, which is how TikTok Shop videos look. A Shop link marks the post
as selling a product - it doesn't tell an affiliate apart from the brand's own
shop account.

Some fields (subtitle track field name, cover URLs, `isPinned`/`isSlideshow`,
`authorMeta.friends`) are mapped from general TikTok API knowledge rather than
independently re-verified live — see the confidence notes in
`src/normalize/clockworks.js`. Run once for real and spot-check a few items
against a past clockworks dataset before pointing production traffic at this
actor.

### `synapse-formatted` Output Schema (red-synapse-dbs-be)

Set `outputSchema: "synapse-formatted"` to get items shaped like the
`ScrapedThread` model behind red-synapse-dbs-be's `POST /api/v1/ingest`, so a
caller can group the dataset by `tag` and post it as
`{ scraped_at, tag, total_posts, posts: [...] }` without reshaping. The default
(`clockworks`) is unchanged.

```json
{
  "post_id": "7123456789012345678",
  "shortcode": "7123456789012345678",
  "post_url": "https://www.tiktok.com/@username/video/7123456789012345678",
  "text": "Video caption #dbs",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "user": {
    "user_id": "6812345678901234567",
    "username": "username",
    "full_name": "Display Name",
    "profile_url": "https://www.tiktok.com/@username",
    "profile_pic_url": "https://...",
    "is_verified": false,
    "follower_count": 12000
  },
  "likes": 50000, "replies": 1200, "reposts": 500, "quotes": null,
  "reshares": 3000, "views": 500000, "saves": 1200, "follows": 12000,
  "images": [],
  "videos": ["https://..."],
  "is_reply": false,
  "source": "api",
  "platform": "tiktok",
  "content_type": "video",
  "duration_seconds": 45,
  "hashtags": "#dbs #digibank",
  "music_name": "original sound",
  "music_author": "username",
  "tag": "Bank DBS"
}
```

Differences from `compat`, all dictated by the backend model: `platform` is
always `tiktok` (the backend defaults to `threads`), `videos` is a list of URL
strings with the duration in `duration_seconds`, `hashtags` is one
space-separated string, and `saves`/`follows`/`music_*`/`content_type` are
filled. `tag` is the job query (search term, hashtag, profile, or URL) that
produced the post; the backend matches posts to products by the payload-level
tag, so group items by it. `content_type` is `slideshow` for photo carousels
(`images` filled, `videos` empty) and `video` otherwise. Items without a post
id or a timestamp are dropped. Comments are not included.

## Usage

### On Apify Platform

1. Create a new actor on [Apify Console](https://console.apify.com)
2. Set the build to use the Dockerfile
3. Configure input:
   ```json
   {
     "hashtags": ["SamsungGalaxyS25Ultra"],
     "resultsPerPage": 100,
     "sessionCookies": "sessionid=...; sessionid_ss=...; sid_tt=...; sid_guard=..."
   }
   ```

### Locally

```bash
# Install dependencies
npm install
npx playwright install chromium

# Create input.json in the project root (gitignored) - main.js falls back to
# reading it when Actor.getInput() returns nothing (i.e. not running on the
# Apify platform)
cat > input.json <<'EOF'
{
  "hashtags": ["fyp"],
  "sessionCookies": "sessionid=...; sessionid_ss=...; sid_tt=...; sid_guard=..."
}
EOF

npm start
```

No `APIFY_TOKEN`/`APIFY_PROXY_PASSWORD` set means the actor runs without Apify
Proxy (see the "Local development" branch in `main.js`'s proxy setup) -
requests go out directly on the machine's own IP instead. That's fine for a
home/residential connection and skips Apify Proxy bandwidth cost entirely,
but loses IP rotation - keep concurrency modest and expect TikTok to start
challenging/rate-limiting a single IP sooner on very large batches than it
would behind rotating residential proxies. Output lands in
`storage/datasets/default/` as one JSON file per item.

### With Apify CLI

```bash
apify login
apify create tiktok-scraper --template project_empty
# Copy files to the new project
cd tiktok-scraper
apify run
```

## Architecture

```
src/
  main.js              # Actor entry point, input validation, crawler setup
  cookies.js           # Cookie parsing/normalization/validation
  intercept.js         # Network response interception + endpoint routing
  paginate.js          # Scroll-based pagination with stall detection
  antibot.js           # Captcha detection, backoff, session rotation
  subtitles.js         # Native TikTok subtitle fetch + KV store re-hosting
  normalize/
    shared.js          # Shared video item normalization (compat schema)
    searchItem.js      # Search endpoint normalizers
    challengeItem.js   # Hashtag/challenge normalizer
    comment.js         # Comment normalizer
    clockworks.js      # clockworks/tiktok-scraper-compatible normalizer
```

## How It Works

1. **Browser Launch**: Playwright launches a headless Chrome instance
2. **Cookie Injection**: Session cookies are injected into the browser context
3. **Resource Blocking**: Heavy resources (images, media, fonts) are blocked to reduce bandwidth
4. **Navigation**: The page navigates to TikTok search/hashtag/profile URL
5. **Network Interception**: Responses from TikTok API endpoints are intercepted
6. **Scroll Pagination**: The page scrolls to trigger infinite scroll, loading more results
7. **Normalization**: Raw API responses are normalized to the output schema
8. **Dataset Output**: Items are pushed to the Apify dataset

## Profile analysis data

Added for creator profile analysis (Afflo): everything below is what TikTok
itself exposes publicly. All fields are additive — existing clockworks fields
are unchanged. All three modes (`hashtags` search, `postUrls`, `profiles`)
return the same clockworks shape; which fields get filled depends on the
options below (the `synapse-formatted` output is not affected).

| To get | `hashtags` (search) | `postUrls` | `profiles` |
|--------|---------------------|------------|------------|
| `tiktokShopProducts`, `categoryType`, `videoMeta.duration`, `authorMeta.heart` | always | always | always |
| `contentCategories`, `locationCreated`, full `moderation` | `enrichPostDetails` | always | `enrichPostDetails` |
| `authorProfile` (+ `PROFILE_SNAPSHOTS`) | `includeAuthorProfiles` | `includeAuthorProfiles` | always |
| `comments` / `comments[].replies` | `includeComments` / `includeReplies` | same | same |

**Per post** (clockworks output, every mode):

| Field | What it is |
|-------|------------|
| `tiktokShopProducts` | The products behind the keranjang kuning: `productId`, `title`, `shortTitle`, `sellerId`, `categories` (TikTok Shop category path, e.g. `["Kesehatan", "Obat & Pengobatan Alternatif", "Obat Herbal"]`), `productUrl`, `source`. Price is not exposed (TikTok sends 0) |
| `contentCategories` | TikTok's own content labels, e.g. `["Health & Wellness", "Fitness & Health"]`. Only on the post's own page: filled in `postUrls` mode, or with `enrichPostDetails` |
| `categoryType` | TikTok's numeric content category id (no public name mapping) |
| `locationCreated` | Country the post was made in, e.g. `ID` (post page only) |
| `moderation` | `isProhibited`, `takeDown`, `warnings`, `penaltyStatus`, `isReviewing`, `isAigc` |
| `videoMeta.duration` / `definition` / `width` / `height` | Video length (seconds) and resolution |
| `authorMeta.heart` / `authorMeta.digg` | Total likes the account has received / given |
| `comments` | With `includeComments`: `id`, `text`, `createTimeISO`, `diggCount`, `replyCount`, `language`, `isHighPurchaseIntent` (TikTok's own purchase-intent flag), `isReply`, `parentCommentId`, `isByAuthor` (written by the post's creator), `likedByAuthor`, `pinnedByAuthor`, `repliedByAuthor` (the creator replied; needs `includeReplies`), `user` (`id`, `uniqueId`, `nickname`, `profileUrl`, `verified`), and `replies` (same shape, with `includeReplies`; `null` when not fetched). `comments` itself is `null` when comments weren't fetched for the post |

**Per account** (profile jobs, or any mode with `includeAuthorProfiles`):
`authorProfile` on every item, and all snapshots of the run in the key-value
store record `PROFILE_SNAPSHOTS` (one per account, even when a profile has no
posts). For search/post items the profile page is read with a plain HTTP
request, falling back to opening it in the browser when TikTok answers with
its JS-challenge page:

```json
{
  "scrapedAt": "2026-10-23T06:54:49.227Z",
  "uniqueId": "rtariany",
  "followerCount": 87641,
  "followingCount": 3734,
  "heartCount": 5643302,
  "videoCount": 639,
  "accountCreateTimeISO": "2020-06-20T05:29:55.000Z",
  "ttSeller": false,
  "commerceUser": false,
  "language": "id",
  "verified": false,
  "privateAccount": false
}
```

The profile counts are exact; `authorMeta.fans` on post items stays TikTok's
rounded figure (87600). **Follower growth** can't be backdated — TikTok only
shows the current count — so run profile jobs on a schedule and keep each
`scrapedAt` snapshot.

**Not available from TikTok publicly**: follower history, audience
demographics (age, gender, location — only the account owner sees them),
commenter region/follower count, watch time, product price and sales.

**How it works / why**: two things made profile jobs return 0 items until
2026-10-23. (1) The page init script redefined `navigator.webdriver` and
stubbed `window.chrome`; TikTok detects that and answers the profile feed
(`/api/post/item_list/`) with an empty body. (2) That feed's items are in
`itemList`, which the normalizer didn't read. Comments had the same
empty-body problem when the post page loaded them itself, so they are now
fetched with `fetch()` from inside the open TikTok page (the page's own SDK
signs the call) — no extra page load per post. Replies come the same way from
`/api/comment/list/reply/`. Item collection stops once a job's pagination is
done, so the recommended videos TikTok loads on later post/profile page visits
never leak into the job's results.

## Known Limitations

- **Search depth**: ~300-450 items max per query due to TikTok's internal limits
- **Media URLs**: `videoMeta.downloadAddr`/`coverUrl`/`originalCoverUrl` are signed TikTok CDN links with an `x-expires` query param. Measured from real scrape output (2026-09-18): valid for **~46-48 hours (about 2 days)** from the time of scraping, not the "~2 hours" a much shorter-lived signed-URL pattern would suggest — `red-pharmatiq-api` re-uploads these to its own storage as soon as it processes the webhook (normally within minutes of the run finishing), well inside that window, so this is informational rather than a problem for that flow today
- **Personalization**: Results are personalized per account (logged-in vs anonymous differ)
- **Account risk**: Heavy scraping may rate-limit or ban the account; use throwaway accounts

## Cost Optimization

- Resource blocking reduces bandwidth by ~90%
- Network interception avoids DOM parsing overhead
- Session rotation distributes load across multiple accounts
- Configurable max items and pagination limits

## License

ISC

## Geo data

`extractGeo` returns `items[].geo`:

| Field | Meaning |
|---|---|
| `locationCreated` | Country the post was made in (ISO alpha-2), from the post page |
| `poi` | The place the creator tagged (name, address, city, GeoNames ids; `countryIso` is the GeoNames country id converted to ISO). Only ~2-3% of posts have one |
| `coordinates` / `place` | A latitude/longitude pair found anywhere in the raw item and the country + nearest city it resolves to offline (`@rapideditor/country-coder`, `offline-geocode-city`). `null` when TikTok sends none |
| `countryCode` / `countrySource` | Country used by `postCountries`: coordinates, else `locationCreated`, else the tagged place |

Checked on real data (2026-11-17, 20 posts incl. 12 with a tagged place, plus profiles): TikTok's web pages return **no latitude/longitude** for posts or profiles. The post `poi` has no coordinates and its `/location/...` page answers 404; the profile `user` object has no region or country (only `language`). The reverse-geocoding path is in place and unit-tested, and `geoDebug` reports any coordinate field TikTok adds later. Until then the country filter relies on `locationCreated`.
