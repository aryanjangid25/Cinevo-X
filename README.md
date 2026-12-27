# Cinevo-X

A full-stack movie streaming platform: browse real TMDB data, keep a personal list, watch together, and stream
videos that an admin has added from private AWS S3 storage or a shared Google Drive folder and verified.

**Live site:** https://cinevo-x.vercel.app · **API health:** https://cineverse-api-0ys0.onrender.com/api/health

## Features

### Discover
- Trending, popular, top-rated and upcoming lists, genres, search with filters and movie details
- **Discover by Mood** (`/moods`): Comedy, Action, Mind-bending, Thriller, Feel-good and Mystery, each a set of TMDB discover filters
- **Find Similar Movies**: TMDB recommendations, genres, themes, director and lead cast, plus content similarity (TF-IDF and cosine similarity) shown as "% similar"
- **Surprise Me**: a random pick for anyone, or picks based on your list, ratings and history when signed in
- **Made For You** (signed in): ranked recommendations with reasons, favourite-genre onboarding and a trending fallback ([how it works](docs/API.md#recommendations---get-apirecommendations-user))
- **Trending in Your Favourite Genres** (signed in): rows for your top genres, without repeats between rows

### Watch
- Video player with seeking, speed, subtitles, resume and automatic renewal of expiring links
- **Watch Party**: private rooms, synchronized playback, live chat and reactions ([details](docs/WATCH_PARTY.md))
- An **Available** page listing only the movies that can be played

### Accounts
- bcrypt passwords, `httpOnly` cookie sessions, password reset, profiles, user and admin roles
- My List, Continue Watching, watch history and reviews, stored per account

### Admin
- Dashboard for movies, videos, users, storage and analytics
- Direct-to-S3 multipart uploads with progress, cancel and resume, across one or two AWS accounts
- **Paste a Google Drive link** to add a video without uploading it
- A movie becomes "available" only after real-file verification (ffprobe), activation and admin approval

## Technology stack
| Layer | Tools |
| --- | --- |
| Frontend | React 19, Vite, Tailwind CSS 4, React Router, Socket.IO client |
| Backend | Node.js, Express 5, Mongoose, Socket.IO |
| Data | MongoDB Atlas, TMDB API |
| Video storage | AWS S3 (optional CloudFront), Google Drive (optional, read-only) |
| Hosting | Vercel (frontend), Render (API) |

## Architecture
    Browser ──▶ Vercel (React app; /api/* is forwarded) ──▶ Render (Express) ──▶ MongoDB Atlas
       │                                                        ├──▶ TMDB API
       │                                                        └──▶ Google Drive (videos streamed through the API)
       └── S3 uploads and playback through short-lived signed URLs ──▶ private S3 / CloudFront

## Installation
Needs Node 20.19+ or 22.12+, a TMDB token and a MongoDB connection string. Step-by-step help: [LOCAL_SETUP.md](LOCAL_SETUP.md).

    git clone https://github.com/aryanjangid25/Cinevo-X.git
    cd Cinevo-X
    npm run install:all
    cp server/.env.example server/.env     # add TMDB_READ_ACCESS_TOKEN, MONGODB_URI, JWT_SECRET
    npm --prefix server run seed:categories
    ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-passw0rd' npm --prefix server run seed:admin
    npm run dev:server                     # terminal 1: API on :5000
    npm run dev                            # terminal 2: site on :5173

To play video, set up at least one video source: [AWS S3](docs/AWS_SETUP.md) or [Google Drive](#google-drive-video-source).

## Google Drive video source
Drive is read-only: the app never uploads to it.

1. In Google Cloud, enable the Drive API and create a service account with a JSON key.
2. Share **one** Drive folder with the service account's e-mail as **Viewer**.
3. Set these in `server/.env` (or on Render), then restart the API:

       GOOGLE_SERVICE_ACCOUNT_EMAIL=name@your-project.iam.gserviceaccount.com
       GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
       GOOGLE_DRIVE_FOLDER_ID=your-folder-id

4. In the admin area, open **Videos**, choose **Paste a Drive link** and pick the movie.
5. **Verify**, **Turn on**, then **Publish**.

The file must sit directly inside the shared folder and be MP4, WebM, MOV or MKV. Drive videos always stream
through the API, so they use the server's bandwidth.

## Adding a video from S3
Upload it in **Videos**, then **Verify**, **Turn on** and **Publish**. H.264 + AAC MP4 is the safest format for browsers.

## Environment variables
| Variable | Required | Purpose |
| --- | --- | --- |
| `TMDB_READ_ACCESS_TOKEN` (or `TMDB_API_KEY`) | yes | Movie data |
| `MONGODB_URI` | yes | Database |
| `JWT_SECRET` | in production | Signs sessions (32+ characters) |
| `CLIENT_ORIGIN` | in production | Exact URL of the site |
| `COOKIE_SAMESITE`, `TRUST_PROXY` | in production | See [deployment](docs/DEPLOYMENT.md) |
| `S3_ACCOUNT1_*` (`S3_ACCOUNT2_*`) | for S3 video | Private storage |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`, `GOOGLE_DRIVE_FOLDER_ID` | for Drive video | Read-only Drive source |
| `PROXY_SECRET` | optional | Same value on Vercel and Render, so rate limits count each visitor |
| `SMTP_*`, `APP_URL` | for reset e-mail | Mail delivery |

Full list with defaults: [`server/.env.example`](server/.env.example). The frontend needs none when `/api` is proxied
(see [`.env.example`](.env.example)).

## Testing
`npm test` runs the client and server tests; `npm run lint` and `npm run build` check the frontend. Database suites need `TEST_MONGODB_URI` and are **skipped** without it
(the summary does not count them as skipped). The GitHub Actions workflow supplies MongoDB and ffmpeg.

## Scripts
| Command | What it does |
| --- | --- |
| `npm run install:all` | Install frontend and backend packages |
| `npm run dev` / `npm run dev:server` | Start the site / API |
| `npm run build` | Production build |
| `npm --prefix server run s3:check` | Test the S3 connection |

## Documentation
- [Run locally](LOCAL_SETUP.md)
- [Watch Party](docs/WATCH_PARTY.md)
- [Deployment](docs/DEPLOYMENT.md)
- [API reference](docs/API.md)
- [AWS setup](docs/AWS_SETUP.md)
- [Security and testing audit](docs/AUDIT.md)
- [Development notes](docs/DEVELOPMENT.md)

## Limitations
One video quality per movie (no adaptive streaming), no custom artwork upload, in-memory cache, rate limits and
Watch Party presence (single API instance). A free Render service sleeps when idle, so the first request can be slow.
Only upload and stream videos you have the rights to.

This product uses the TMDB API but is not endorsed or certified by TMDB.
