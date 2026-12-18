# CineVerse

A movie streaming platform, built in 10 phases. **Current: Phase 4 (Authentication & user profiles).**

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
| `SESSION_DAYS`, `BCRYPT_ROUNDS` | Session length (default 7) and bcrypt cost (default 12) |
| `COOKIE_SAMESITE` | `lax` (dev default), `none` (production default), `strict`. `none` implies `Secure` |
| `LOGIN_ATTEMPTS_PER_15_MIN`, `REGISTRATIONS_PER_HOUR`, `RESET_REQUESTS_PER_HOUR` | Per-IP brute-force limits |
| `APP_URL` | Frontend URL used in password-reset links (default: first `CLIENT_ORIGIN`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Password-reset e-mail. Without `SMTP_HOST` development prints the link in the server console and production sends nothing |
| `TEST_MONGODB_URI` | Only for `npm run test:server`: a MongoDB the tests may create/drop throw-away databases on |

**Frontend `.env`** (see `.env.example`): `VITE_API_URL` - public URL of the deployed API (production only).

## Backend (Phase 3)
Full reference: **[docs/API.md](docs/API.md)**. Eight Mongoose models (`User`, `Movie`, `VideoAsset`,
`Watchlist`, `WatchHistory`, `Review`, `Category`, `UploadLog`), validated REST endpoints, centralised
errors, read and write rate limits, an explicit-origin CORS allow-list, and `/api/health` + `/api/health/ready`.
Video files are never stored in MongoDB, only their S3 metadata (upload itself is Phase 6).

## Authentication & profiles (Phase 4)
Full reference in [docs/API.md](docs/API.md#authentication---apiauth).

- **Accounts**: register, log in, log out, forgot/reset password, edit profile (name, preset avatar), change password.
- **Passwords** are hashed with bcrypt (cost 12) and never stored or returned in plaintext. Rules: 8-72 bytes, one letter, one number.
- **Sessions** are JWTs in an `httpOnly` cookie (`Secure; SameSite=None` in production), so page scripts cannot read them.
  The user is re-checked in the database on every request: suspending an account, changing a role, or changing/resetting a
  password takes effect immediately and signs the affected sessions out.
- **Roles**: `user` and `admin`. Registration can only create users; the first admin comes from `npm --prefix server run seed:admin`.
  Admin API routes return 403 to everyone else, and the frontend `RequireAuth role="admin"` guard hides them in the UI
  (the dashboard itself is Phase 8).
- **Abuse protection**: per-IP limits on failed logins, registrations and reset requests; identical responses for
  "unknown e-mail" and "wrong password"; reset tokens are random, single-use, expire after 30 minutes and only their SHA-256 is stored;
  state-changing requests from origins outside `CLIENT_ORIGIN` are rejected (CSRF).
- **Frontend**: `AuthContext`, `RequireAuth` (guards `/profile`), `GuestOnly` (login/signup), account menu in the navbar,
  pages `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/profile`.
- My List still lives in this browser's localStorage; moving it to MongoDB is Phase 5.

**Running locally (no hosting).** Everything runs on your machine for now: frontend on `http://localhost:5173`, API on
`http://localhost:5000`, MongoDB on `mongodb://127.0.0.1:27017`. Cookies are same-site in this setup, so no extra config is needed.
Deployment is not set up yet.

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
      src/services/                  passwords/JWT/cookies, mailer, availability rules, TMDB snapshots, upload logging
      src/middleware/                auth (JWT), roles, CSRF origin check, rate limits, errors, DB guard
      src/scripts/                   seed:categories, seed:admin
      src/tmdb/                      TMDB client (auth, timeout, cache) + response normalisers
      test/                          node:test suites + mock TMDB server
    docs/API.md                      API reference
    src/
      lib/                           API client, TMDB image URL builder, formatters
      hooks/                         useApi, useInfiniteMovies, useDebouncedValue, useInView
      context/                       image configuration, My List, auth (AuthContext)
      components/{auth,layout,movie,ui}  reusable UI (route guards, navbar/user menu, cards, forms, avatars)
      pages/

## Routes
`/` `/movies?list=&genre=` `/categories` `/my-list` `/search?q=` `/movie/:id` `/login` `/signup` `/forgot-password` `/reset-password?token=` `/profile` (sign-in required) and a 404 page.

## Tests
`npm run test:server` runs three suites:

- `api.test.js` - 29 tests of the TMDB proxy against a mock TMDB server (no network, credentials or database needed).
- `db.test.js` - 40 integration tests against a **real MongoDB** (validation, roles, availability rules,
  duplicates, injection attempts, rate limits).
- `auth.test.js` - 32 integration tests of Phase 4 (registration rules, bcrypt, cookies, forged/expired JWTs, suspension,
  role changes, profile edits, password change/reset, brute-force limits, CSRF origin check, production config).

  The two database suites need a real MongoDB: set `TEST_MONGODB_URI` (e.g. `mongodb://127.0.0.1:27017` or an
  Atlas test cluster); each run uses a throw-away database that is dropped afterwards. Without it these tests are skipped.
