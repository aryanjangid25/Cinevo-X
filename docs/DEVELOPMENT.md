# Cinevo-X development notes (phases 1-9)

Detailed notes per phase. Overview and setup: [README](../README.md). Deployment: [DEPLOYMENT.md](DEPLOYMENT.md), which replaces the Vercel + Render note below.

## Architecture

    Browser (React/Vite)  ──/api──▶  Express backend (server/)  ──▶  TMDB API v3
                                      holds the credentials,       └─▶  MongoDB Atlas
                                      caches, validates, normalises      (users, catalogue, video metadata,
                                                                          lists, history, reviews, logs)

The browser never calls TMDB for data and never sees TMDB credentials. Only TMDB *image* URLs
(public CDN, no credentials) are loaded directly by the browser.

## Run locally
Needs Node 20.19+ or 22.12+.

1. Get free TMDB credentials at <https://www.themoviedb.org/settings/api>
   (the **API Read Access Token** is recommended).
2. Create a free MongoDB Atlas cluster (<https://cloud.mongodb.com>): add a database user, allow your IP
   under *Network Access*, and copy the connection string.
3. Install and configure:

       npm run install:all
       cp server/.env.example server/.env     # paste your TMDB token and MONGODB_URI into server/.env
       npm --prefix server run seed:categories   # optional: categories from TMDB genres
       # also set JWT_SECRET in server/.env (see below), then create your first admin:
       ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-passw0rd' npm --prefix server run seed:admin

4. Start both servers (two terminals):

       npm run dev:server    # API on http://localhost:5000
       npm run dev           # site on http://localhost:5173 (proxies /api to :5000)

Other commands: `npm run lint`, `npm run build`, `npm run preview`, `npm run test:server`.

## Environment variables

**`server/.env`** (never commit; see `server/.env.example`)

| Variable | Purpose |
| --- | --- |
| `TMDB_READ_ACCESS_TOKEN` or `TMDB_API_KEY` | TMDB credentials (one is required) |
| `CLIENT_ORIGIN` | Allowed browser origin(s) for CORS, comma separated |
| `PORT` | API port (default 5000) |
| `TMDB_LANGUAGE`, `TMDB_REGION` | Optional localisation (e.g. `en-US`, `IN`) |
| `MONGODB_URI` | Atlas connection string (required in production; without it only the TMDB routes work locally) |
| `MONGODB_DB_NAME` | Optional database name override |
| `TMDB_CACHE_TTL_SECONDS`, `RATE_LIMIT_PER_MINUTE`, `WRITE_RATE_LIMIT_PER_MINUTE` | Optional tuning |
| `JWT_SECRET` | Signs session tokens. **Required in production** (32+ chars; the server refuses to start without it). In development a random one is used if unset |
| `SESSION_DAYS`, `BCRYPT_ROUNDS` | Session length (default 7) and bcrypt cost (default 12; production refuses < 10) |
| `TRUST_PROXY` | Number of reverse proxies in front of the API, 0-5 (default 1 in production, 0 in development) |
| `COOKIE_SAMESITE` | `lax` (dev default), `none` (production default), `strict`. `none` implies `Secure` |
| `LOGIN_ATTEMPTS_PER_15_MIN`, `REGISTRATIONS_PER_HOUR`, `RESET_REQUESTS_PER_HOUR` | Per-IP brute-force limits |
| `APP_URL` | Frontend URL used in password-reset links (default: first `CLIENT_ORIGIN`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Password-reset e-mail. Without `SMTP_HOST` development prints the link in the server console and production sends nothing |
| `S3_ACCOUNT1_*`, `S3_ACCOUNT2_*` | Video storage: `REGION`, `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, `LABEL`, `STORAGE_LIMIT_GB`, `ENABLED`. Account 2 is optional. See `server/.env.example` and [docs/AWS_SETUP.md](AWS_SETUP.md) |
| `S3_STORAGE_STRATEGY`, `S3_DEFAULT_ACCOUNT`, `S3_MULTIPART_THRESHOLD_MB`, `S3_PART_SIZE_MB`, `S3_MAX_FILE_GB`, `S3_PRESIGN_TTL_SECONDS`, `STORAGE_ALERT_PERCENT` | Optional upload tuning (defaults in `.env.example`) |
| `TEST_MONGODB_URI` | Only for `npm run test:server`: a MongoDB the tests may create/drop throw-away databases on |

**Frontend `.env`** (see `.env.example`): `VITE_API_URL` - public URL of the deployed API (production only).

## Backend (Phase 3)
Full reference: **[docs/API.md](API.md)**. Eight Mongoose models (`User`, `Movie`, `VideoAsset`,
`Watchlist`, `WatchHistory`, `Review`, `Category`, `UploadLog`), validated REST endpoints, centralised
errors, read and write rate limits, an explicit-origin CORS allow-list, and `/api/health` + `/api/health/ready`.
Video files are never stored in MongoDB, only their S3 metadata (upload itself is Phase 6).

## Authentication & profiles (Phase 4)
Full reference in [docs/API.md](API.md#authentication---apiauth).

- **Accounts**: register, log in, log out, forgot/reset password, edit profile (name, preset avatar), change password.
- **Passwords** are hashed with bcrypt (cost 12) and never stored or returned in plaintext. Rules: 8-72 bytes, one letter, one number.
- **Sessions** are JWTs in an `httpOnly` cookie (`Secure; SameSite=None` in production), so page scripts cannot read them.
  The user is re-checked in the database on every request: suspending an account, changing a role, or changing/resetting a
  password takes effect immediately and signs the affected sessions out.
- **Roles**: `user` and `admin`. Registration can only create users; the first admin comes from `npm --prefix server run seed:admin`.
  Admin API routes return 403 to everyone else, and the frontend `RequireAuth role="admin"` guard hides them in the UI
  (the dashboard is Phase 8, below).
- **Abuse protection**: per-IP limits on failed logins, registrations and reset requests; identical responses for
  "unknown e-mail" and "wrong password"; reset tokens are random, single-use, expire after 30 minutes and only their SHA-256 is stored;
  state-changing requests from origins outside `CLIENT_ORIGIN` are rejected (CSRF).
- **Frontend**: `AuthContext`, `RequireAuth` (guards `/profile`), `GuestOnly` (login/signup), account menu in the navbar,
  pages `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/profile`.
- My List now lives in MongoDB (Phase 5, below).

**Deploying with Vercel + Render.** The two are different *sites*, so the cookie is third-party and some browsers (notably Safari)
block it. The robust setup is to make the API look same-site by proxying it through Vercel: leave `VITE_API_URL` empty and put
this in `vercel.json` before the SPA fallback (replace the host with your Render URL):

    { "rewrites": [
      { "source": "/api/:path*", "destination": "https://YOUR-API.onrender.com/api/:path*" },
      { "source": "/(.*)", "destination": "/index.html" } ] }

Set `CLIENT_ORIGIN` on Render to your Vercel URL either way. Full deployment steps come in Phase 10.

## User features & personalisation (Phase 5)
Everything here is stored in MongoDB per account; reference in [docs/API.md](API.md).

- **My List** (`/my-list`, sign-in required): add/remove from any card, the details page or the quick-view; saved server-side, so it follows you across devices.
  Visitors who press the button are sent to log in and brought back. Movies saved in this browser *before* accounts existed are copied into the account
  the first time you sign in (one time, then the browser copy is deleted).
- **Continue Watching** (Home row) and **Watch history** (`/history`): the API stores playback position and duration (one entry per movie, finished at 95%,
  restarted if watched again), with a progress bar on cards, "Watched 2 days ago" captions, remove-one and clear-all (with confirmation).
  The details page shows "You watched 25%. Resume from 29:57." The logic that decides *when* to save (every ~15 s, on pause/seek/end, on closing the tab)
  and *where* to resume is in `src/lib/progress.js` + `src/hooks/usePlaybackProgress.js` and is unit tested; **the Phase 7 video player calls them**,
  so watching a movie now creates history, Continue Watching and resume points.
- **Made For You** (Home, signed in): 20 films ranked from your favourite genres, list, history and ratings, each with a short reason, plus up to two
  "Because you ..." rows. Choose genres from the home row or Account > Edit profile. New accounts see this week's trending films until there is something to go on.
  It reloads when you change My List, Continue watching or your genres.
- **Reviews** (movie details page): 1-5 star rating with optional text, average from Cinevo-X members, edit and delete your own review (with confirmation),
  "show more". Only signed-in members can write; only the author can edit; admins can delete for moderation. Review text is shown as plain text.
- **Search & filters** (`/search`): title search with debounce plus **genre**, **release year** and **sort** (best match, most popular, highest rated, newest).
  Filters work with or without text and live in the URL, so a filtered search can be shared. Note: TMDB can't text-search *and* filter by genre/re-sort,
  so those combinations are applied to the 100 best title matches (the page says so).

## Video storage & uploads (Phase 6)
Admin only. Setup (buckets, CORS, IAM, billing alerts): **[docs/AWS_SETUP.md](AWS_SETUP.md)**; endpoints in [docs/API.md](API.md#video-uploads---apiuploads-admin-only).

- **How it works**: the admin page `/admin/videos` (menu > *Admin dashboard* > *Videos*) asks the API to start an upload. The API picks the account, creates the
  `VideoAsset` record (status *uploading*) and returns short-lived signed URLs; the browser sends the file **directly to S3** (small files in one request,
  large ones in parallel parts), then the API completes it and checks the stored size. Video bytes never touch MongoDB or the Node server.
- **Two AWS accounts**: Account 1 is required for uploads; Account 2 is optional. Missing, half-configured or disabled accounts are skipped, so the app always works on Account 1.
  Selection is per upload or automatic (`default` or `least-used`). Each account has its own bucket, region, credentials and soft storage limit (default 5 GB, enforced by Cinevo-X, counting uploads in progress).
- **Progress, cancel, recovery**: live progress with speed and time left; cancel aborts the S3 upload and removes partial data; failed parts retry automatically; an interrupted upload can be **resumed** (choose the same file again) or discarded from *Unfinished uploads*.
- **Storage monitoring**: per-account usage, file count, reserved bytes and alerts (warning at `STORAGE_ALERT_PERCENT`, critical at 95%, full at 100%); *Test connection* checks listing, multipart, signing and Block Public Access; `?live=true` measures the real bucket.
- **Logs and deletion**: every start, success, failure, cancellation and delete is written to the upload log. Deleting a video removes the S3 object first, then the record.
- **Security**: keys only in server env vars; private buckets; least-privilege IAM; server-chosen object keys; signed `Content-Type`; size verification; format whitelist (.mp4 .m4v .webm .mov .mkv); admin-only endpoints. A video that is still uploading can never be verified or activated.
- Changed behaviour: `DELETE /api/video-assets/:id` now also deletes the file from S3 (use `?metadataOnly=true` for records whose bucket is not configured here), and registering an existing object checks that it exists in the configured bucket.
- Only upload videos you have the rights to host and stream.

## Video player & streaming (Phase 7)
Endpoints in [docs/API.md](API.md#currently-available---apiavailable-public); CloudFront setup in [docs/AWS_SETUP.md](AWS_SETUP.md#7-optional-cloudfront-for-playback).

**A movie is "Currently available" only when ALL of these hold** (checked on every request, never trusted from one flag):
1. its video finished uploading, 2. the video **passed verification**, 3. an admin switched playback **on**, 4. an admin **published** (approved) the movie.
The admin page `/admin/videos` has the buttons in that order: **Verify**, **Turn on**, **Publish**. Un-verifying, failing a re-check, turning playback off or deleting
the video removes the movie from the list immediately.

- **Verification** (`POST /api/video-assets/:id/verify`) reads the *real file in S3* with ffprobe through a temporary signed link and checks: **format** (MP4/MOV/WebM with browser-playable
  codecs: H.264/VP9/AV1 video, AAC/MP3/Opus/Vorbis audio, 8-bit H.264; MKV is accepted with H.264/VP8/VP9/AV1 video and AAC/MP3/Opus/Vorbis audio, with a browser warning; HEVC, AC-3 etc. are rejected with a fix), **duration**, **resolution** (labelled 360p-2160p by width and height,
  so a 1920x800 film is 1080p), **audio** present, and **playback availability** (reachable through a temporary link, range requests work, size matches the upload; through CloudFront too, when configured).
  Warnings that do not block: slow-start MP4 (index at the end of the file), a runtime that differs a lot from the movie's. **Quality labels come only from this check**: an admin cannot type
  a quality or mark a video "verified" (`PATCH` accepts only on/off and resetting). ffprobe ships with the server (`@ffprobe-installer/ffprobe`); set `FFPROBE_PATH` to use your own.
- **Streaming is for signed-in members.** `GET /api/playback/:tmdbId` returns a **temporary link** (default 2 h, `PLAYBACK_URL_TTL_SECONDS`), never the permanent object URL. Delivery (`PLAYBACK_DELIVERY`):
  `auto` (default) = **CloudFront signed URL** if the account has CloudFront configured, else a **signed S3 URL**; `signed` = always signed S3; `proxy` = the API streams the file itself
  with full **HTTP Range** support (206/416, HEAD) behind a short-lived per-video, per-viewer token that is re-checked on every request (turning a video off or suspending the viewer stops it at once).
  Signed S3 / CloudFront links are served by AWS (seeking is native and the video does not pass through the server); `proxy` needs no bucket CORS but does route video bytes through the API.
- **The player** (`/watch/:id`): play/pause, seek bar (click, drag, keyboard) with buffered range, 10-second back/forward, volume/mute, speed 0.5-2x, fullscreen, subtitles (.srt/.vtt, uploaded in the
  admin page, converted to WebVTT), loading indicator, **resume** ("Resumed from 29:57 · Start over"), Continue Watching/history saving, and keyboard shortcuts (Space/K, arrows, J/L, M, F, C, < >, 0-9).
  Volume, mute and subtitle language are remembered in the browser.
- **Expired or failing links are handled, not shown to the viewer.** Browsers do not reliably report a failed request after a signed link expires (Chromium just stops), so the player fetches a fresh link
  *before* asking for video with an old one (on seek, play, or near expiry) and resumes from the same second; it also renews on errors and after 12 s of stalled loading. After repeated failures, or if the movie
  was taken down, it shows a clear message with *Try again*.
- **Where it shows up**: Home row *Currently available to watch*, page `/available` (genre, search, sort), an *Available* badge on any movie card in the app, and *Watch now / Resume from* on the details page.
  Cards show poster, title, genres, year, **verified quality**, subtitle marker, Available badge and a Watch now button.
- **Privacy/safety**: signed links and probe URLs never appear in API responses, logs, errors or the database; ffprobe is run with a forced demuxer and network-only protocols (a file that pretends to be a playlist
  cannot read local files); streams carry `Cross-Origin-Resource-Policy: cross-origin` so a Vercel front end can embed them.
- New env vars: `PLAYBACK_DELIVERY`, `PLAYBACK_URL_TTL_SECONDS`, `STREAM_REQUESTS_PER_MINUTE`, `FFPROBE_PATH`, and per account `S3_ACCOUNTn_CLOUDFRONT_DOMAIN / _KEY_PAIR_ID / _PRIVATE_KEY` (see `.env.example`).
- **Changed behaviour** (deliberate): quality, duration, resolution and audio can no longer be set by hand in `POST/PATCH /api/video-assets` (400), and `PATCH` can no longer set `verificationStatus: "verified"`;
  use `/verify`. Movies get a `playCount` (counted when a viewer presses play) for the Phase 8 analytics.
- Only stream videos you have the rights to host and stream.

## Testing, optimisation & security audit (Phase 9)

Full findings, and exactly which checks were and were not run, are in [`AUDIT.md`](AUDIT.md).

- `server/test/security.test.js` runs the real Express app (no database needed) and checks the authorisation of every route, hostile input, CORS/CSRF/helmet, token forgery, rate limits and public-data leaks.
- `vercel.json` now sends a Content-Security-Policy and other security headers. **Edit `connect-src` and `media-src` if your API or CDN is not on `*.onrender.com` / `*.cloudfront.net`.**
- Fixes: public catalogue no longer exposes `availability.approvedBy`; `TRUST_PROXY` is configurable (rate limits could be dodged by spoofing `X-Forwarded-For`); bcrypt cost floor of 10 in production.

## Admin dashboard (Phase 8)
Signed-in admins open **Admin dashboard** from the account menu (`/admin`). Everything is admin-only in the UI (route guard) **and** in the API (every call re-checks the role).
`/admin/uploads` (the Phase 6/7 address) redirects to `/admin/videos`.

| Section | What you can do |
| --- | --- |
| **Overview** `/admin` | Total users, total/available/unavailable movies, playable videos, total plays, total video storage, recent uploads, and a **Needs attention** list (storage nearly full, videos waiting for verification or failed, failed uploads, unfinished uploads) |
| **Movies** `/admin/movies` | Search/filter/sort the catalogue; **add** a movie from TMDB (search or TMDB id; an existing movie is never overwritten); **edit** title, tagline, description, release date, runtime, genres, **poster and backdrop** (chosen from TMDB's own image list for that film); **feature** a movie; **make available/unavailable**; **delete** (refused while the movie still has videos) |
| **Videos** `/admin/videos` | The Phase 6/7 tools: upload to a chosen storage account with progress/cancel/resume, verify, switch playback on, publish, subtitles, delete with confirmation |
| **Users** `/admin/users` | Search/filter accounts, see details and activity counts, **suspend/reactivate**, **make admin / remove admin** |
| **Storage** `/admin/storage` | Usage of each AWS account against its limit, alerts, total consumption, uploaded file count, connection test, **upload history** with a *Failed* filter |
| **Analytics** `/admin/analytics` | Total plays, most-watched movies (plays, viewers, finishers), active users (24 h / 7 d / 30 d), recent activity feed |

Design decisions worth knowing:
- **Featured really does something**: when at least one featured movie has a backdrop, the home-page banner shows the featured movies (labelled *Featured*); otherwise it shows trending as before.
- **Quality is not editable.** Phase 7's rule is that only a *verified* quality may be shown, so the quality label comes from the Verify button (real ffprobe), never from a form field.
- **Availability still follows the video**: *Make available* is disabled until the movie has a verified video with playback on, and the server refuses it otherwise.
- **User-management safeguards**: you cannot change your own role or status; the last active admin can never be demoted or suspended (also protected against two admins acting at the same moment); changing a role asks for **your own password**; suspending signs the person out on every device and their old sessions stay dead even after reactivation.
- **Movies may only use TMDB images** (the model stores TMDB paths). Uploading custom artwork would need public image storage and is not part of this phase.
- **Adding movies** always starts from a real TMDB record; there is no "invent a movie without a TMDB id" form.

Backend: `GET /api/admin/overview`, `GET /api/admin/analytics`, `GET /api/admin/movies`, `GET /api/admin/tmdb/:tmdbId/images`, `GET /api/users/:id`, `PATCH /api/users/:id` (see [docs/API.md](API.md#admin-dashboard---apiadmin-admin-only)).

## Limitations (Phase 8)
- **Plays are totals per movie**, counted when someone presses play. There is no per-day play history, so no time-series chart (that needs an event collection: a new model, left for you to approve).
- **"Active users"** counts people who signed in or watched during the period; it reads all matching ids into memory, which is fine for thousands of users but should become an aggregation at much larger scale.
- No audit trail of admin actions (who suspended whom) beyond the existing video upload log.
- Public lists (`/api/available`) are cached for 30 s, so an *unavailable* movie may keep its badge for up to 30 s; playback itself is checked live and is refused immediately.
- Tested with real MongoDB, a mock TMDB and a mini S3 (see Tests). Not yet run against the real TMDB, real AWS or the deployed site.

## Limitations (as of Phase 7)
- **Not yet run against real AWS.** Phase 7 was tested with the real AWS SDK against a mini S3 server, real ffprobe on real ffmpeg-generated files, real MongoDB and a real Chromium
  (see Tests), but **not against real S3 or CloudFront**. CloudFront signatures are verified against the key's public key in tests; whether *your* distribution accepts them depends on your CloudFront setup
  (Verify reports it if not). Run one real upload, **Verify**, **Publish** and watch it before relying on it. Signature maths for S3 links is the AWS SDK's; S3 itself enforces it.
- The browser test used Chromium (no H.264 decoder in that build), so playback was exercised with WebM (VP8/VP9 + Opus). H.264/AAC MP4 is verified by ffprobe and is what browsers decode natively, but
  it was not *played* in the automated run.
- Seamless link renewal is not possible with a plain `<video>`: when a link expires during playback the player reloads from the same position (a brief re-buffer). With the default 2-hour lifetime most films never hit it.
- One video quality is played per movie (the best verified, active one); there is no quality switcher or adaptive streaming (HLS/DASH) yet. Subtitles are admin-uploaded; there are no automatic or in-browser-generated captions.
- Playback requires an account. Browsing the available list does not.
- See *Phase 7 status and known issues* above for what was and was not tested.
- The full admin dashboard is **Phase 8**; the upload/verify/publish page is a working stand-in.
- Browsers cannot remember a chosen file, so resuming an interrupted upload after closing the tab needs the same file selected again.
- Usage figures come from Cinevo-X's records (`?live=true` compares with the bucket, capped at 20,000 objects). Cinevo-X limits are not AWS billing: set budget alerts in each AWS account.

## Phase 7 status and known issues
**Requirements:** the Currently available section (all four gates, card fields), the player (play/pause, volume, fullscreen, progress bar, seek, speed, resume, continue watching,
subtitles, loading indicator, error handling), streaming (temporary links, CloudFront, range requests, no permanent URLs, expired-link handling, seeking) and verification (resolution, duration,
playback availability, audio, format; only verified labels; metadata alone never makes a movie available) are all implemented and tested as described under *Tests*.
**What "tested" does and does not cover:** everything ran against a real MongoDB, real ffprobe/ffmpeg, the real AWS SDK (against a mini S3 server) and a real Chromium, **not** against real S3 or a real
CloudFront distribution, and playback was played in Chromium with WebM (that build has no H.264 decoder). Firefox, Safari, iOS fullscreen and real phones were not tested.

Known issues and trade-offs:
- **Link renewal causes a brief re-buffer.** A plain `<video>` cannot swap its source seamlessly; when a signed link expires mid-playback the player reloads from the same second. With the default 2-hour link most films never reach it.
- **The play/pause button label can lag.** The button follows the browser's `pause`/`play` events, which Chromium sometimes delivers late (up to ~1 s was seen under load), so the icon can briefly show the old state. Playback itself is not affected.
- **Verification runs inside the API process** (ffprobe, at most 2 at a time, 60 s limit each). On a very small host a verification can be slow; it reports "server busy" rather than failing silently.
- **The `PLAYBACK_URL_TTL_SECONDS` floor is 120 s** in production; the browser test lowers it to 6 s only through a test hook, so renewal on real 2-hour links is covered by the same code path, not observed over 2 hours.
- **One quality per movie**, no adaptive streaming/quality switcher; subtitles are admin-uploaded only.
- **The browser end-to-end test is manual** (needs Python, Playwright, Chromium, ffmpeg, MongoDB) and is not part of `npm test`.
- **Test history, for transparency.** While building the browser test, two real bugs were found and fixed in the player (a failed request after link expiry is not reported by Chromium, so renewal is now proactive; and after a renewal the viewer's
  "was playing" intent was read from the element, which pauses itself on errors). The remaining failures seen during development were test-script mistakes (substring selector `Play` also matching `Playback speed`, controls auto-hiding,
  throttle too slow for smooth playback), all corrected. Final state: both delivery modes pass 26/26; across the last full runs one run failed 4 checks, caused by the `Play` selector mistake and fixed afterwards.
- **Inherited from Phase 6:** its three database-backed tests were wrong (they reused a movie another test deletes; an outdated "no failed logs" assertion) because Phase 6 was never run against a real database. They are corrected in this phase.

## Limitations (Phase 5, still true)
- (Resolved in Phase 7: the player now creates watch history.) The API, Continue Watching/History pages and the progress
  logic are finished and tested; to see them with data before then, send progress with the API (e.g. `PUT /api/history/<tmdbId>` while signed in).
- Recommendations are content-based (genres, keywords, TMDB's own suggestions), not learned from other members; with very little activity they are broad.
- Recommendations consider the 15 most recent saves, watches and ratings, and are not paginated.
- Search text + genre/sort looks at the top 100 matches only (see above). "Highest rated" needs 200+ votes when browsing without text.
- Progress saves are write requests and share the per-IP write limit (default 60/min); one viewer uses about 4/min.
- Removing items while paging through a very long history can skip one item on the next page (offset pagination).

## API (`/api/movies`, TMDB proxy)

| Endpoint | Description |
| --- | --- |
| `GET /trending?window=day\|week&page=` | Trending |
| `GET /popular`, `/top-rated`, `/upcoming` `?page=` | Lists |
| `GET /<list>?genre=<id>&page=` | Any list filtered by genre (uses TMDB discover) |
| `GET /genres` | Genre list |
| `GET /search?q=&page=` | Title search (adult titles excluded) |
| `GET /:id` | Details with director and top cast |
| `GET /:id/similar?page=` | Similar movies |
| `GET /discover?q=&genre=&year=&sort=&page=` | Search + filters + sorting (Phase 5; see [docs/API.md](API.md)) |
| `GET /config` | TMDB image configuration (base URL + sizes) |
| `GET /api/health` | Liveness + whether credentials are configured |

Lists return `{ page, totalPages, totalResults, results[] }` (`totalPages` is capped at 500, TMDB's limit).
Errors are `{ error: { status, message } }`; upstream failures are mapped to 404 / 502 / 503 / 504 with safe messages.
The server adds a 5-minute in-memory cache (with request de-duplication), per-IP rate limiting, Helmet and CORS.

## Structure
    server/
      src/{config,app,index}.js      Express app + startup (fails fast if MongoDB is unreachable)
      src/db/                        Mongoose connection
      src/models/                    8 Mongoose models
      src/{routes,controllers}/      REST endpoints; src/validators/ input validation
      src/storage/                   S3 accounts, selection, signed URLs, multipart, usage alerts (Phase 6)
      src/services/                  passwords/JWT/cookies, mailer, availability rules, TMDB snapshots, upload logging,
                                     taste.js + recommendations.js (Phase 5)
      src/middleware/                auth (JWT), roles, CSRF origin check, rate limits, errors, DB guard
      src/scripts/                   seed:categories, seed:admin
      src/tmdb/                      TMDB client (auth, timeout, cache), response normalisers, discover.js (search/filter/sort)
      test/                          node:test suites + mock TMDB server
    docs/API.md                      API reference
    src/
      lib/                           API client, TMDB image URL builder, formatters
      hooks/                         useApi, useInfiniteMovies, useDebouncedValue, useInView
      context/                       image configuration, My List (MongoDB-backed), auth, toasts
      lib/progress.js, movies.js     playback-progress rules (tested), saved-entry adapters
      components/{auth,layout,movie,review,ui}  reusable UI (route guards, navbar/user menu, cards, review section, forms, avatars)
      pages/

## Routes
`/` `/available` `/movies?list=&genre=` `/categories` `/search?q=&genre=&year=&sort=` `/movie/:id` `/login` `/signup` `/forgot-password` `/reset-password?token=`; sign-in required: `/watch/:id` `/my-list` `/history` `/profile`; admin only: `/admin` `/admin/movies` `/admin/videos` `/admin/users` `/admin/storage` `/admin/analytics`; and a 404 page.

## Tests
`npm test` runs the client logic tests (`npm run test:client`, 43 tests, no setup) and then the server suites (`npm run test:server`, the MongoDB-free suites need no setup; the MongoDB-backed suites below add ~160 more and are skipped unless `TEST_MONGODB_URI` is set):

| Suite | Tests | Needs |
| --- | --- | --- |
| `api.test.js` TMDB proxy | 29 | nothing (mock TMDB) |
| `discover.test.js` search/filters (Phase 5) | 31 | nothing |
| `taste.test.js` recommendation scoring and ranking | 16 | nothing |
| `storage.test.js` S3 config/usage/multipart (Phase 6) | 26 | nothing (fake S3 under the real AWS SDK) |
| `uploads.test.js` upload flow (Phase 6) | 30 | nothing |
| `media.test.js` **verification rules, real ffprobe on real files**, Range/token/subtitle helpers, signed S3 + CloudFront links (Phase 7) | 27 | ffmpeg (skipped without it) |
| `security.test.js` **Phase 9**: 250 checks of the real app (authorisation of all 76 routes, hostile input, CORS/CSRF/headers, token forgery, rate limits, data leaks, production config) | 250 | nothing (user lookup stubbed) |
| `db.test.js` backend rules, roles, validation, availability | 43 | MongoDB |
| `auth.test.js` Phase 4 | 32 | MongoDB |
| `personalization.test.js` My List, history, reviews, recommendations | 36 | MongoDB |
| `admin.test.js` **Phase 8**: dashboard numbers, movie list/filters, TMDB images, featured flag, user details, suspend/reactivate, role change with password, self-change and last-admin protection | 25 | MongoDB |
| `playback.test.js` **Phase 7 API**: verification over signed links, every availability gate, signed/CloudFront/proxy playback, Range streaming, expiry, subtitles, play counts | 34 | MongoDB + ffmpeg |

Set `TEST_MONGODB_URI` (e.g. `mongodb://127.0.0.1:27017` or an Atlas test cluster) for the database suites; each run uses a throw-away database that is dropped afterwards.
Without it those suites are skipped (so a plain `npm test` is not a full result).

**Browser end-to-end tests (Phase 7 and 8, optional, manual).** `server/test/e2e/` drives a real Chromium through the whole flow: the admin verifies, switches on, publishes and adds subtitles
**through the real admin page**; a visitor finds the movie; a viewer watches, seeks (bar, keys, click), changes speed, uses subtitles, mutes, goes fullscreen, resumes after a reload, survives an
**expired playback link** mid-movie, and sees a clear message when the movie is taken down; plus a phone-sized layout check. It needs MongoDB, ffmpeg, Python with `playwright` and Chromium
(`pip install playwright && playwright install chromium`). Run it for each delivery mode:

    E2E_DELIVERY=signed node server/test/e2e/harness.mjs      # terminal 1: API + mini S3 + a real uploaded video (set E2E_MONGODB_URI if needed)
    API_PROXY_TARGET=http://127.0.0.1:5055 npx vite --port 5173 --host 127.0.0.1   # terminal 2
    python3 server/test/e2e/admin.e2e.py                       # terminal 3: Phase 8 dashboard (22 checks). Run on a FRESH harness: it expects the starting data
    python3 server/test/e2e/playback.e2e.py                    # terminal 3: Phase 7 player (restart the harness first; repeat with E2E_DELIVERY=proxy)

The harness uses a mock TMDB and a throttled mini S3, and shortens link lifetimes only for the expiry steps. Last results: Phase 8 dashboard **22/22**; Phase 7 player **26/26 in `signed` mode and 26/26 in `proxy` mode** (re-run after the Phase 8 changes).
