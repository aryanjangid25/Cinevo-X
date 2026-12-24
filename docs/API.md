# Cinevo-X API reference (Phase 7)

Base URL: `http://localhost:5000` locally, your Render URL in production. All bodies are JSON.

## Conventions

**Errors** always look like `{ "error": { "status": 400, "message": "...", "details": [...] } }`
(`details` only on validation errors: `[{ "field": "rating", "message": "..." }]`).

| Status | Meaning |
| --- | --- |
| 400 | Validation failed / malformed JSON / bad id |
| 401 | Not signed in |
| 403 | Signed in but not allowed |
| 404 | Not found |
| 409 | Conflict (duplicate, or a rule such as "no verified video") |
| 413 | Body larger than 50 KB |
| 429 | Rate limited (`RATE_LIMIT_PER_MINUTE` reads+writes, `WRITE_RATE_LIMIT_PER_MINUTE` writes) |
| 503 | Database or TMDB unavailable |

**Pagination**: `?page=1&limit=20` (limit 1-50). Responses: `{ page, limit, total, totalPages, results[] }`.
**Ids**: documents have a string `id` (24-hex). Movies in lists/reviews/history are keyed by `tmdbId` (number).
**Query strings**: each parameter may appear once; repeats are rejected with 400.

**Auth column**: `public`, `user` (signed in), `admin`.
"Signed in" means a valid session: the `cv_token` httpOnly cookie set by login/register (browser app), or an
`Authorization: Bearer <token>` header carrying the same JWT (API tools). See [Authentication](#authentication---apiauth).
The Phase 3 `X-Dev-User-Id` header no longer exists.

**Browser requirements**: send requests with `credentials: 'include'`. State-changing requests (POST/PUT/PATCH/DELETE)
whose `Origin` header is not in `CLIENT_ORIGIN` are refused with 403 (CSRF defence).

## Health

| | Auth | |
| --- | --- | --- |
| `GET /api/health` | public | Liveness: `{ ok, tmdbConfigured, database: connected\|disconnected\|not_configured, uptimeSeconds }`. Use for Render's health check. |
| `GET /api/health/ready` | public | 200 only when MongoDB is connected, otherwise 503. |

## TMDB proxy (Phase 2, unchanged)
`/api/movies/...` - see the main README. Works without MongoDB.

## Catalogue movies - `/api/catalog/movies`
Movies stored in Cinevo-X's own database (the ones you can attach videos to).

| | Auth | Description |
| --- | --- | --- |
| `GET /` | public | List. Filters: `q` (title contains), `genre` (TMDB genre id), `year`, `availability` (`available`\|`unavailable`), `featured` (bool). `sort`: `recent` (default), `newest`, `oldest`, `rating`, `title`. |
| `GET /:id` | public | By database id. |
| `GET /tmdb/:tmdbId` | public | By TMDB id. |
| `POST /import` | admin | `{ tmdbId }` - create from TMDB (201) or refresh TMDB fields of an existing one (200). Never changes availability, featured or videos. |
| `POST /` | admin | Create manually. Required: `tmdbId`, `title`. Optional: `tagline, overview, posterPath, backdropPath` (TMDB paths like `/abc.jpg`), `releaseDate` (YYYY-MM-DD; year derived), `releaseYear, runtime, genres[{tmdbId,name}], rating (0-10), voteCount, featured, credit` (licence/attribution text, max 500). |
| `PATCH /:id` | admin | Same fields, all optional. `tmdbId`, `availability` and `videoAssets` cannot be changed here. |
| `PATCH /:id/availability` | admin | `{ status: "available"\|"unavailable" }`. **"available" returns 409 unless the movie has at least one verified, active video.** Records who approved and when. |
| `DELETE /:id` | admin | 409 while the movie still has videos. |

Non-admins never receive `videoAssets` (they point at storage).

## Video assets - `/api/video-assets` (admin only)
Metadata for videos stored in S3. **No video bytes are stored in MongoDB.** Uploads go through `/api/uploads` (below); these endpoints list, register and manage records.

| | Description |
| --- | --- |
| `GET /` | List. Filters: `movie`, `status` (`pending\|verified\|failed`), `accountId`. Each row also has `movieInfo { id, tmdbId, title, availability }`; verified rows carry `quality`, `durationSeconds`, `media` and `verification.checks/warnings`. |
| `GET /:id` | One record. |
| `POST /` | Register a stored file. Required: `movie` (id), `fileName`, `fileSize` (bytes), `storage { accountId, bucket, objectKey, region? }`. Optional: `contentType`. Starts `pending` and inactive. `accountId`: lowercase letters/digits/`-`/`_`. Object keys may not contain `..` or start with `/`. The same bucket+key can only be registered once (409). `quality`, `durationSeconds`, `resolution` and `hasAudio` are **rejected (400)**: they are results of verification. |
| `PATCH /:id` | Lifecycle only: `isActive` (on/off; only a **verified** video can be on), `verificationStatus` (`pending\|failed` only, to pull a video back; `"verified"` is rejected, use `/verify`), `verificationNotes`. Un-verifying deactivates. If a movie loses its last verified+active video it is automatically set to unavailable. Quality fields are rejected (400). |
| `POST /:id/verify` | **Phase 7.** Body `{ allowNoAudio?: boolean }`. Reads the real file through a temporary signed link and checks format/codecs, duration, resolution (-> quality label), audio, range-request support and size (and CloudFront delivery when configured). Always 200 with `{ asset, report: { passed, failures[], warnings[], checks } }` when the file could be examined; a failing file is saved as `failed` with the reason in `verification.notes` and is deactivated (and its movie unpublished if it was the last playable video). 409: still uploading / bucket not configured / already being verified. 503: ffprobe missing or the server is busy (2 checks at once). |
| `GET /:id/subtitles` | Subtitle tracks (`id, language, label, sizeBytes`; never the text). |
| `POST /:id/subtitles` | `{ language (en, pt-BR), label, format: "srt"\|"vtt", content }`. SRT is converted to WebVTT. Max 300 KB, 10 tracks per video, one per language+label. |
| `DELETE /:id/subtitles/:subId` | Remove a track. (Deleting the video removes its subtitles too.) |
| `DELETE /:id` | Deletes the S3 object, then the record and the movie's reference (see Phase 6 changes below). `?metadataOnly=true` removes only the record. |

**Phase 6 changes.** `POST` checks (when the account is configured on this server) that the bucket is the configured one and the object exists, and stores its real size. `DELETE /:id` removes the S3 object first, then the record; it returns 409 if the bucket is not configured here unless `?metadataOnly=true`, and 502 (record kept) if S3 fails. Records have `upload.status` (`uploading` | `complete`); an uploading video cannot be verified or activated.

## Currently available - `/api/available` (public)
Movies that can be watched **right now**: availability `available` with an approving admin, **and** a video that finished uploading, is **verified** and switched **on**. Shape is TMDB-like so every movie card works with it.

| | |
| --- | --- |
| `GET /` | Paginated. Filters `q`, `genre` (TMDB id), `year`; `sort`: `recent` (default), `rating`, `newest`, `title`. Items: `{ id (TMDB), title, overview, posterPath, backdropPath, releaseDate, year, rating, voteCount, runtime, genres[{id,name}], available: true, quality (verified label), durationSeconds, hasSubtitles, credit }` (`credit` is the licence line, or null). Never contains storage details. Cached 30 s. |
| `GET /ids` | `{ ids: [tmdbId...] }`, used for the *Available* badge on cards. |
| `GET /:tmdbId` | The same card, or `{ available: false }`. |

## Playback - `/api/playback` (signed-in members)
| | |
| --- | --- |
| `GET /:tmdbId` | 404 unless the movie is available. Returns `{ movieId, title, quality, durationSeconds, mimeType, delivery, url, expiresAt, issuedAt, subtitles[{id,language,label}] }`. `delivery` is `cloudfront` (signed CloudFront URL), `signed` (signed S3 URL) or `proxy` (a path on this API with a short-lived token). The permanent bucket/key is never returned. Not cached (`no-store`). Call again when `expiresAt` passes. |
| `POST /:tmdbId/play` | 204. Counts one play (call it when the viewer presses play, not when a link is issued). |
| `GET /:tmdbId/subtitles/:subId` | `text/vtt`. |

## Streaming proxy - `GET\|HEAD /api/stream/:assetId?token=...` (only with `PLAYBACK_DELIVERY=proxy`)
Authorised by the token from `GET /api/playback/:tmdbId` (bound to one video and one viewer, expires with the link, not usable as a session token). Supports `Range: bytes=a-b`, `a-`, `-n` (206 + `Content-Range`),
whole-file 200, HEAD, 416 for impossible ranges; multi-range requests are answered with the whole file. 403 invalid/expired token, 404 video no longer playable (checked on every request).
Has its own rate limit (`STREAM_REQUESTS_PER_MINUTE`, default 600/IP) so seeking does not use up the normal API budget.

## Video uploads - `/api/uploads` (admin only)
The browser uploads to S3 directly; these endpoints plan, sign, complete and cancel. All are 401 signed out / 403 for members.

| Endpoint | Description |
| --- | --- |
| `POST /` | `{ movie, fileName, fileSize, accountId? }` -> 201 `{ asset, upload: { mode: "single"\|"multipart", partSize, partCount, contentType } }`. Only .mp4 .m4v .webm .mov .mkv; 413 over `S3_MAX_FILE_GB`; 409 if the chosen account is unavailable/full (an explicit choice is never silently replaced); 503 if no storage is configured. Without `accountId` the strategy picks an account with room. |
| `GET /` | Unfinished uploads (paginated). |
| `GET /:id` | Status plus `parts` S3 already holds (for resuming). 410 if the S3 session expired. |
| `POST /:id/parts` | `{ partNumbers: [1..50] }` -> `{ method: "PUT", headers, urls: [{ partNumber, url, expiresAt }] }`. Single mode returns one URL and the required `Content-Type` header. |
| `POST /:id/complete` | Assembles the parts, checks the stored size equals `fileSize`, marks `complete`. 409 lists missing parts; 422 (file discarded) on size mismatch. Safe to repeat. |
| `POST /:id/abort` | `{ reason?: "cancelled"\|"failed", message? }` -> 204. Aborts the S3 session, deletes stray data and the record. 409 if already complete (delete the video instead). |

## Storage - `/api/storage` (admin only)
| Endpoint | Description |
| --- | --- |
| `GET /?live=true` | `{ configured, strategy, defaultAccountId, limits, totalBytes, accounts[] }`. Each account: `id, label, status (ready\|not_configured\|misconfigured\|disabled), problems, region, bucket, limitBytes, usedBytes, reservedBytes, files, uploading, percentUsed, level (none\|ok\|warning\|critical\|full)`; `live` adds `bucketUsage`. Never contains credentials. |
| `POST /:accountId/test` | Connection test: `listBucket`, `multipartUpload`, `presign`, `blockPublicAccess`. 409 if the account is not ready. |

`GET /api/health` also reports `storageConfigured`.

## Upload log - `GET /api/upload-logs` (admin)
Append-only audit trail (`register`, `upload`, `verify`, `update`, `delete`). Filters: `status` (`in_progress\|success\|failed\|cancelled`), `action`, `accountId`, `movie`.

## Categories - `/api/categories`
| | Auth | |
| --- | --- | --- |
| `GET /` | public | Active categories sorted by `sortOrder`, name (admins also see inactive). |
| `POST /` | admin | `name` (2-60), optional `slug` (auto-generated), `tmdbGenreId`, `description`, `sortOrder`, `isActive`. Name/slug/genre id must be unique (409). |
| `PATCH /:id`, `DELETE /:id` | admin | |

`npm run seed:categories` fills categories from TMDB's genre list.

## My List - `/api/watchlist` (user)
Saved per account in MongoDB. Each entry keeps a snapshot of the movie so the list renders without asking TMDB:
`{ id, tmdbId, title, overview, posterPath, releaseDate, releaseYear, rating, voteCount, genres: [{ tmdbId, name }], addedAt }`
(entries saved before Phase 5 may lack `overview`, `releaseDate`, `voteCount` and `genres`).

| | |
| --- | --- |
| `GET /` | Saved movies, newest first (paginated). |
| `GET /ids` | `{ tmdbIds: [...] }` - cheap way to show the "in my list" state on cards. |
| `POST /` | `{ tmdbId }`. 201 when added, 200 if already there (idempotent). Details are looked up server-side (404 for ids that don't exist on TMDB). |
| `POST /import` | `{ tmdbIds: [1-50 ids, newest first] }` -> `{ added, alreadySaved, skipped }`. Used once to move the pre-account, browser-only list into the account. Idempotent; unknown ids are skipped, not fatal. |
| `DELETE /:tmdbId` | 204, or 404 if not in the list. |

## Watch history & continue watching - `/api/history` (user)
Entries carry the same movie snapshot as My List plus `positionSeconds`, `durationSeconds`, `completed`, `lastWatchedAt`.

| | |
| --- | --- |
| `GET /` | Most recently watched first (paginated). `?inProgress=true` returns only started, unfinished movies ("Continue Watching"). |
| `GET /:tmdbId` | Resume position for one movie (404 if none). |
| `PUT /:tmdbId` | `{ positionSeconds, durationSeconds }` - sent periodically by the player. Creates or updates one entry per movie; `completed` becomes true at 95% and is reset if the movie is started again. `positionSeconds` may not exceed `durationSeconds` (1-86400 s). |
| `DELETE /:tmdbId` | Remove one entry. |
| `DELETE /` | Clear all of the caller's history. |

## Reviews - `/api/reviews`
| | Auth | |
| --- | --- | --- |
| `GET /movie/:tmdbId` | public | `{ results, page, totalPages, total, summary: { average, count }, mine }`, newest first. Authors expose only `{ id, name, avatar }` (never an e-mail). `mine` is the caller's own review for this movie (or `null`; always `null` for guests), so a page can offer "edit" without paging. `Cache-Control: private, no-store`. |
| `GET /me` | user | The caller's reviews. |
| `POST /` | user | `{ tmdbId, rating (whole number 1-5), body? (max 2000) }`. One review per user per movie (409 otherwise). Text is plain text: control characters are stripped and blank-line runs collapsed; markup is stored verbatim and must be rendered escaped (the React UI does). |
| `PATCH /:id` | author only | `rating`, `body`. Not even admins can edit someone else's words. |
| `DELETE /:id` | author or admin | Admins may delete for moderation. |

## Recommendations - `GET /api/recommendations` (user)
The "Made For You" feed, built from the signed-in caller's own activity and favourite genres. Never cached by browsers or proxies.
The user is taken from the session only. `?includeSaved=true` also allows titles that are already in My List.

    { personalized: true,
      basis: "activity" | "preferences" | "trending",
      genres: [{ id, name }],                       // the caller's top genres (at most 3)
      favouriteGenres: [{ id, name }],
      sections: [
        { id: "made-for-you", title: "Made For You", results: [movie + { reason }] },
        { id: "because-1002", title: "Because you watched ...", seed: { id, title }, results: [movie] } ] }

**Favourite genres** are saved with `PATCH /api/users/me` `{ favouriteGenres: [tmdbGenreId] }` (up to 8, all different; `[]` clears). Admin user views omit them.

**Signals.** Saved +2; watched +1 / +2 (at least 10%) / +3 (finished); rated 5 / 4 / 3 stars +4 / +3 / +1; rated 2 / 1 stars **-2 / -3**, which replaces
the other weights for that film. Each favourite genre adds +4 to that genre. The newest 15 of each kind are used.

**Candidates** come from TMDB: discover by top genres, recommendations for the two strongest titles, and discover by those titles' keywords.
This week's trending films fill any gap, and are the whole feed for a brand-new account (`basis: "trending"`, `personalized: false`).

**Ranking** (`server/src/services/taste.js`): genre match 40%, recommended-from-your-titles 25%, shared keywords 15%, vote quality 15%, popularity 5%.
Films averaging below 5 with 100+ votes, or in genres you dislike on balance, are dropped. No single title may supply more than 8 of the 20
where it is the only reason. Watched, rated and saved films are excluded, and a title appears once on the page.

## Search, filters and sorting - `GET /api/movies/discover` (public, TMDB-backed)
| Query | |
| --- | --- |
| `q` | Optional title text (max 100). Without it the whole catalogue is browsed. |
| `genre` | A TMDB genre id (see `/api/movies/genres`). |
| `year` | Release year, 1888 to next year + 4. |
| `sort` | `relevance` (only meaningful with `q`; the default there), `popularity` (the default without `q`), `rating`, `newest`. |
| `page` | 1-500. |

Without `q`, TMDB's discover does everything natively (`rating` requires 200+ votes so one-vote "10/10" titles don't win; `newest` excludes unreleased titles).
With `q` alone, or `q` + `year`, TMDB's search paginates natively. TMDB cannot text-search *and* filter by genre or re-sort, so for `q` + `genre` or a
non-relevance `sort` the server takes the **100 best matches** (5 pages), filters/sorts them and paginates that list itself. Those responses add
`refined: true` and `truncated` (true when TMDB had more than 100 matches). Invalid values return 400 before TMDB is contacted.

## Authentication - `/api/auth`
Responses are `Cache-Control: no-store`. The user object is `{ id, name, email, role, status, avatar, avatarUrl, lastLoginAt, createdAt, updatedAt }`;
password hashes, token versions and reset tokens are never returned.

| | Auth | Description |
| --- | --- | --- |
| `POST /register` | public | `{ name, email, password }` -> **201** `{ user }` and sets the session cookie. 409 if the e-mail is taken (case-insensitive). Always creates a `user`; role/status in the body are ignored. 10 per hour per IP. |
| `POST /login` | public | `{ email, password }` -> `{ user }` + cookie. 401 `Incorrect email or password.` for unknown e-mail **and** wrong password (identical response and timing). 403 for suspended accounts. Failed attempts are limited to 10 per 15 minutes per IP (successful logins are not counted). |
| `POST /logout` | public | Clears the cookie. 204. |
| `GET /me` | public | `{ user }`, or `{ user: null }` when signed out (200 either way, so the app can check the session quietly). |
| `POST /forgot-password` | public | `{ email }` -> always 200 with the same message, whether or not the account exists. If it does, an e-mail with a single-use link (valid 30 minutes) is sent. 5 per hour per IP. |
| `POST /reset-password` | public | `{ token, password }` -> 200. 400 `This reset link is invalid or has expired.` for unknown, used, replaced or expired tokens. Signs out every existing session; does not log in. |

**Password rules** (registration, reset, change): 8+ characters, at most 72 bytes (bcrypt's limit), at least one letter and one number.
**Name**: 2-60 characters, no `<` or `>`. **E-mail**: valid, max 254, stored lower-case.

**Sessions.** A signed HS256 JWT (`iss=cineverse`, `sub=<user id>`, `tv=<tokenVersion>`) valid for `SESSION_DAYS` (default 7).
It is checked against the database on every request: suspended users, role changes and a changed `tokenVersion`
(bumped on password change/reset) take effect immediately.
Cookie: `cv_token`, `HttpOnly`, `Path=/`; `SameSite=Lax` in development, `Secure; SameSite=None` in production (frontend and API are on different sites).

## Users - `/api/users`
| | Auth | |
| --- | --- | --- |
| `GET /me` | user | The caller's profile (bare user object). |
| `PATCH /me` | user | `{ name?, avatar? }` -> `{ user }`. `avatar` is one of `amber, ember, violet, teal, rose, sky, lime, slate`. At least one field is required; any other field (role, email, status...) is ignored. |
| `POST /me/password` | user | `{ currentPassword, newPassword }` -> `{ user, message }`. 400 with `details[0].field = "currentPassword"` if wrong. New password must meet the rules and differ from the current one. Signs out all *other* devices and refreshes this device's cookie. |
| `GET /` | admin | Paginated. Filters: `q` (name/email), `role`, `status`. |
| `GET /:id` | admin | `{ user, stats: { watchlist, history, reviews, lastWatchedAt } }`. Counts only. 404 unknown id, 400 malformed id. |
| `PATCH /:id` | admin | `{ role?, status?, password? }` -> `{ user }`. **409** when changing yourself, or when it would remove the last active admin. A **role** change needs `password` (the *acting admin's own* password), else 400 with `details[0].field = "password"`. Suspending (`status: "suspended"`) signs the user out everywhere, and sessions from before the suspension stay invalid after reactivation. Setting the value a user already has is a no-op. |

The first admin is created with `npm --prefix server run seed:admin`.

## Admin dashboard - `/api/admin` (admin only)
All responses are `Cache-Control: no-store`; 401 signed out, 403 not an admin. Responses never contain bucket names, object keys, credentials or password data.

| | |
| --- | --- |
| `GET /overview` | `{ users: { total, active, suspended, admins, newLast7Days }, movies: { total, available, unavailable, featured }, videos: { total, playable, verified, awaitingVerification, failedVerification, uploading }, plays: { total }, storage: { configured, totalBytes, files, accounts[], alerts[] }, failedUploadsLast7Days, recentUploads[5] }` |
| `GET /analytics` | `{ totalPlays, titlesWithPlays, activeUsers: { last24Hours, last7Days, last30Days }, mostWatched[10]: { tmdbId, title, plays, viewers, finished }, recentActivity[15]: sign-ups, watching and video operations, newest first }`. "Active" = signed in or watched in the window. |
| `GET /movies` | Paginated catalogue for management (published or not), each with `videoCount` and `playableVideoCount`. Filters: `q`, `availability`, `featured`, `sort` = `recent\|title\|plays\|rating\|newest`. |
| `GET /tmdb/:tmdbId/images` | `{ posters[], backdrops[] }` of `{ path, width, height, language }` from TMDB (best-rated first, max 24 each, only valid TMDB paths). 404 if TMDB does not know the movie. |

Movie editing, featuring, availability, import and delete use the existing `/api/catalog/movies` admin endpoints. Storage and upload history use `/api/storage` and `/api/upload-logs`.

## Watch Party - `/api/watch-party` (signed-in members)
| Method and path | |
| --- | --- |
| `GET /code/:code`, `POST /join` | Preview and join by code (`password` if set). Rate limited per account. |
| `POST /rooms`, `GET /rooms/:id`, `PATCH /rooms/:id` | Create (`tmdbId`, optional `password`, `participantLimit`, `expiresInHours`), read, change (host). |
| `PUT /rooms/:id/ready`, `POST /rooms/:id/start` \| `leave` \| `end` \| `host` | Ready flag; start, leave, end, transfer host. |
| `DELETE /rooms/:id/participants/:userId` | Remove someone (host). |

Real-time events use Socket.IO at `/api/socket.io`. See [WATCH_PARTY.md](WATCH_PARTY.md).

## Data model summary
`User`, `Movie`, `VideoAsset`, `Watchlist`, `WatchHistory`, `Review`, `Category`, `UploadLog` (see `server/src/models/`).
Unique indexes: `User.email`, `Movie.tmdbId`, `Category.slug`, `Category.tmdbGenreId`, `(user, tmdbId)` on Watchlist / WatchHistory / Review, and `(storage.accountId, storage.bucket, storage.objectKey)` on VideoAsset.
