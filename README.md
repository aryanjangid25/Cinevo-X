# Cinevo-X

A full-stack movie streaming platform: browse real TMDB data, keep a personal list, and stream videos that an
admin has uploaded to private AWS S3 storage and verified.

**Live site:** https://cinevo-x.vercel.app · **API health:** https://cineverse-api-0ys0.onrender.com/api/health

## Screenshots
_Add images from the deployed site to `docs/screenshots/` and link them here (home, movie details, player, admin dashboard)._

## Features
- Trending, popular, top-rated and upcoming lists, genres, search with filters, movie details and similar titles
- **Trending in Your Favourite Genres** (signed in): rows for your top genres from this week’s trending and recent popular films, without repeats between rows. API: `GET /api/recommendations/trending-genres[?genre=ID&page=1-3]` (authenticated).
- **Discover by Mood** (`/moods`): Comedy, Action, Mind-bending, Thriller, Feel-good and Mystery, each a set of TMDB discover filters (discovery categories, not promises about how a film feels). API: `GET /api/movies/mood/:mood?page=1` (public).
- **Find Similar Movies** on the movie page: TMDB recommendations and similar titles, genres, themes (keywords), director and lead cast, ranked and explained. The best matches are also compared by content (TF-IDF features and cosine similarity over genres, keywords, people and synopsis), which blends into the order and shows as "% similar". API: `GET /api/movies/:id/similar?explain=true&page=1` (public, no user data).
- Accounts with bcrypt passwords, `httpOnly` cookie sessions, password reset, profiles, user and admin roles
- My List, Continue Watching, watch history and reviews, stored per account
- Watch Party: private rooms, synchronized playback, live chat and reactions ([docs/WATCH_PARTY.md](docs/WATCH_PARTY.md))
- **Made For You** (Cinevo Intelligence): per-person ranked recommendations with reasons, favourite-genre onboarding and a trending fallback
  ([how it works](docs/API.md#recommendations---get-apirecommendations-user))
- Direct-to-S3 multipart uploads with progress, cancel and resume, across one or two AWS accounts
- A movie is "available" only after real-file verification (ffprobe), activation and admin approval
- Video player with seeking, speed, subtitles, resume and automatic renewal of expiring links
- Admin dashboard: movies, videos, users, storage and analytics

## Technology stack
React 19, Vite, Tailwind CSS 4, React Router · Node.js, Express 5, Mongoose · MongoDB Atlas · TMDB API ·
AWS S3 (optional CloudFront) · Vercel and Render

## Architecture
    Browser ──▶ Vercel (React app; /api/* is forwarded) ──▶ Render (Express) ──▶ MongoDB Atlas
       │                                                        └──▶ TMDB API
       └── uploads and playback through short-lived signed URLs ──▶ private S3 / CloudFront

## Installation
Needs Node 20.19+ or 22.12+, a TMDB token and a MongoDB connection string. Step-by-step help: [LOCAL_SETUP.md](LOCAL_SETUP.md).

    npm run install:all
    cp server/.env.example server/.env     # add TMDB_READ_ACCESS_TOKEN, MONGODB_URI, JWT_SECRET
    npm --prefix server run seed:categories
    ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-passw0rd' npm --prefix server run seed:admin
    npm run dev:server                     # terminal 1: API on :5000
    npm run dev                            # terminal 2: site on :5173

## Environment variables
| Variable | Required | Purpose |
| --- | --- | --- |
| `TMDB_READ_ACCESS_TOKEN` (or `TMDB_API_KEY`) | yes | Movie data |
| `MONGODB_URI` | yes | Database |
| `JWT_SECRET` | in production | Signs sessions (32+ characters) |
| `CLIENT_ORIGIN` | in production | Exact URL of the site |
| `COOKIE_SAMESITE`, `TRUST_PROXY` | in production | See [deployment](docs/DEPLOYMENT.md) |
| `S3_ACCOUNT1_*` (`S3_ACCOUNT2_*`) | for video | Private storage |
| `SMTP_*`, `APP_URL` | for reset e-mail | Mail delivery |

Full list with defaults: [`server/.env.example`](server/.env.example). The frontend needs none when `/api` is proxied
(see [`.env.example`](.env.example)).

## Testing
`npm test` runs the client and server tests. Database suites need `TEST_MONGODB_URI` and are **skipped** without it
(the summary does not count them as skipped). The GitHub Actions workflow supplies MongoDB and ffmpeg.

## Documentation
- [Deployment](docs/DEPLOYMENT.md)
- [API reference](docs/API.md)
- [AWS setup](docs/AWS_SETUP.md)
- [Security and testing audit](docs/AUDIT.md)
- [Development notes](docs/DEVELOPMENT.md)

## Limitations
One video quality per movie (no adaptive streaming), no custom artwork upload, in-memory cache and rate limits
(single API instance). Only upload and stream videos you have the rights to.

This product uses the TMDB API but is not endorsed or certified by TMDB.
