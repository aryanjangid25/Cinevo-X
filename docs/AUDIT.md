# Cinevo-X Phase 9 audit: testing, optimisation, security

> The test counts below are from the Phase 9 audit. As of 2026-12-24 `npm test` runs 661 server tests (with `TEST_MONGODB_URI`; fewer without it, as database suites are skipped) and 49 client tests.

Everything below says whether it was **run** or **not run**. Nothing is marked passed without a run.

## Run (results)
| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm run build` | OK (main bundle 370 kB, 117 kB gzip; pages are lazy chunks) |
| `npm run test:client` | 43 / 43 |
| `cd server && npm test` | 402 / 402 (no database). Includes the new `security.test.js` (250) |
| `npm audit --omit=dev` (root and server) | 0 vulnerabilities |
| Authorisation of all 76 API routes (anonymous 401, suspended 401, member 403 on admin routes) | run, in `security.test.js` |
| Operator injection, wrong types, 40 KB strings on every write route; bad/out-of-range query values on every read route | run |
| helmet headers, CORS allow-list, CSRF (foreign Origin), malformed/oversized JSON, error shape (no stack traces, no DB error text) | run |
| Token forgery (alg=none, wrong secret, expired, wrong issuer, old tokenVersion); stream vs session token separation | run |
| Rate limits (general, write, login, register, reset, stream), including `X-Forwarded-For` spoofing | run |
| Production config refusals (short JWT secret, `CLIENT_ORIGIN=*`, low bcrypt, bad `TRUST_PROXY`) | run |
| Mutation checks (removed `requireAdmin` / `validate`, suite failed as it should; files restored) | run |
| Real Chromium (Playwright) at 360, 768, 1280 px on 12 pages: no horizontal overflow, no JS errors, all images have `alt`, below-fold images lazy | run |
| Mobile menu open / Esc close; search debounce (10 keystrokes gave one request); skeleton, empty and error states with Retry; broken-image fallback (TMDB host unreachable); login error when the API reports 503 | run |
| Production build makes one request per endpoint on Home (the doubled calls in dev are React StrictMode) | run |
| CSP from `vercel.json` served in front of the built app: 0 violations on 6 pages; injected inline script is blocked | run |

## Not run (be aware)
- **MongoDB-backed suites** (`admin`, `auth`, `db`, `personalization`, `playback`, about 160 tests) were **skipped**: no MongoDB could be started in the audit sandbox. The Node runner reports them as passing/0 skipped, which is misleading. Run them yourself with `TEST_MONGODB_URI=... npm test` before deploying.
- `server/test/auth.test.js` line ~378 was edited (adds `BCRYPT_ROUNDS: '10'` to satisfy the new floor) and **has not been executed**.
- The Python e2e scripts in `server/test/e2e/` need a real MongoDB and were not run.
- No real AWS S3 / CloudFront, so real upload, signed-URL expiry on S3, and video playback under the CSP `media-src` rule were not exercised in a browser (the fake-S3 and ffprobe tests ran).
- Index coverage was reviewed by reading models vs queries; `explain()` was not run. No load testing.
- No test with a real logged-in browser session (needs the database).

## Findings and fixes
| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| F1 | low | Public catalogue responses included `availability.approvedBy` (an admin user id) | **Fixed** (`projection`), tested |
| F2 | medium | Deployed frontend sent no security headers | **Fixed**: CSP, nosniff, frame deny, referrer, permissions headers in `vercel.json`; also found and fixed that Vite's inline `data:` fonts needed `font-src data:` |
| F3 | low | Production accepted `BCRYPT_ROUNDS=4` | **Fixed**: floor of 10 in production |
| F4 | high | `trust proxy` was hard-coded to 1: a client could spoof `X-Forwarded-For` and dodge every per-IP limit, including login brute-force, when not behind exactly one overwriting proxy | **Fixed**: `TRUST_PROXY` (default 1 prod / 0 dev), tested |

## Accepted trade-offs / remaining limitations
- Registration answers 409 for an existing email (user enumeration trade-off for better UX).
- Login limit is per IP only, with no per-account lockout.
- Rate limiter and TMDB cache are in memory: fine for one Render instance, not shared across several.
- The CSP lists `*.onrender.com`, `*.cloudfront.net`, `*.amazonaws.com`. Tighten `connect-src` / `media-src` to your exact hosts when you deploy.
- Image optimisation relies on TMDB's own sizes and lazy loading; no image proxy.
