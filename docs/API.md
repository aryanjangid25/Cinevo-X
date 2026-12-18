# CineVerse API reference (Phase 4)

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
Movies stored in CineVerse's own database (the ones you can attach videos to).

| | Auth | Description |
| --- | --- | --- |
| `GET /` | public | List. Filters: `q` (title contains), `genre` (TMDB genre id), `year`, `availability` (`available`\|`unavailable`), `featured` (bool). `sort`: `recent` (default), `newest`, `oldest`, `rating`, `title`. |
| `GET /:id` | public | By database id. |
| `GET /tmdb/:tmdbId` | public | By TMDB id. |
| `POST /import` | admin | `{ tmdbId }` - create from TMDB (201) or refresh TMDB fields of an existing one (200). Never changes availability, featured or videos. |
| `POST /` | admin | Create manually. Required: `tmdbId`, `title`. Optional: `tagline, overview, posterPath, backdropPath` (TMDB paths like `/abc.jpg`), `releaseDate` (YYYY-MM-DD; year derived), `releaseYear, runtime, genres[{tmdbId,name}], rating (0-10), voteCount, featured`. |
| `PATCH /:id` | admin | Same fields, all optional. `tmdbId`, `availability` and `videoAssets` cannot be changed here. |
| `PATCH /:id/availability` | admin | `{ status: "available"\|"unavailable" }`. **"available" returns 409 unless the movie has at least one verified, active video.** Records who approved and when. |
| `DELETE /:id` | admin | 409 while the movie still has videos. |

Non-admins never receive `videoAssets` (they point at storage).

## Video assets - `/api/video-assets` (admin only)
Metadata for videos stored in S3. **No video bytes are stored in MongoDB.** The upload pipeline itself is Phase 6; this registers and manages records.

| | Description |
| --- | --- |
| `GET /` | List. Filters: `movie`, `status` (`pending\|verified\|failed`), `accountId`. |
| `GET /:id` | One record. |
| `POST /` | Register a stored file. Required: `movie` (id), `fileName`, `fileSize` (bytes), `storage { accountId, bucket, objectKey, region? }`. Optional: `contentType, quality, durationSeconds, resolution {width,height}, hasAudio`. Starts `pending` and inactive. `accountId`: lowercase letters/digits/`-`/`_`. Object keys may not contain `..` or start with `/`. The same bucket+key can only be registered once (409). |
| `PATCH /:id` | Update technical fields, plus `verificationStatus` (`pending\|verified\|failed`), `verificationNotes`, `isActive`. Rules: a video can only be **verified** if it has a known `quality` and a `durationSeconds`; only a **verified** video can be **active**; un-verifying deactivates it. If a movie loses its last verified+active video it is automatically set to unavailable. |
| `DELETE /:id` | Removes the record and the movie's reference. **Does not delete the S3 object yet (Phase 6).** |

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
| | |
| --- | --- |
| `GET /` | Saved movies, newest first (paginated). Items: `{ id, tmdbId, title, posterPath, releaseYear, rating, addedAt }`. |
| `GET /ids` | `{ tmdbIds: [...] }` - cheap way to show the "in my list" state on cards. |
| `POST /` | `{ tmdbId }`. 201 when added, 200 if already there (idempotent). Title/poster are looked up server-side (404 for ids that don't exist on TMDB). |
| `DELETE /:tmdbId` | 204, or 404 if not in the list. |

## Watch history & continue watching - `/api/history` (user)
| | |
| --- | --- |
| `GET /` | Most recently watched first. `?inProgress=true` returns only started, unfinished movies ("Continue Watching"). |
| `GET /:tmdbId` | Resume position for one movie (404 if none). |
| `PUT /:tmdbId` | `{ positionSeconds, durationSeconds }` - call periodically from the player. Creates or updates; `completed` becomes true at 95%. `positionSeconds` may not exceed `durationSeconds`. |
| `DELETE /:tmdbId` | Remove one entry. |
| `DELETE /` | Clear all of the caller's history. |

## Reviews - `/api/reviews`
| | Auth | |
| --- | --- | --- |
| `GET /movie/:tmdbId` | public | Paginated reviews + `summary { average, count }`. Authors expose only `name` and `avatarUrl`. |
| `GET /me` | user | The caller's reviews. |
| `POST /` | user | `{ tmdbId, rating (whole number 1-5), body? (max 2000) }`. One review per user per movie (409 otherwise). |
| `PATCH /:id` | author only | `rating`, `body`. |
| `DELETE /:id` | author or admin | |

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

Role and status management endpoints arrive with the admin dashboard (Phase 8). The first admin is created with `npm --prefix server run seed:admin`.

## Data model summary
`User`, `Movie`, `VideoAsset`, `Watchlist`, `WatchHistory`, `Review`, `Category`, `UploadLog` (see `server/src/models/`).
Unique indexes: `User.email`, `Movie.tmdbId`, `Category.slug`, `Category.tmdbGenreId`, `(user, tmdbId)` on Watchlist / WatchHistory / Review, and `(storage.accountId, storage.bucket, storage.objectKey)` on VideoAsset.
