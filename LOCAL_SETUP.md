# CineVerse: run everything on localhost

Needs Node 20.19+ (or 22.12+). No Vercel or Render needed.

1. `npm run install:all`
2. `cp server/.env.example server/.env` and fill in:
   - `MONGODB_URI` (MongoDB Atlas connection string; allow your IP in Atlas Network Access)
   - `TMDB_READ_ACCESS_TOKEN`
   - `JWT_SECRET` (any long random text)
   - `S3_ACCOUNT1_REGION`, `S3_ACCOUNT1_BUCKET`, `S3_ACCOUNT1_ACCESS_KEY_ID`, `S3_ACCOUNT1_SECRET_ACCESS_KEY`
   Leave `CLIENT_ORIGIN` as is (`http://localhost:5173`) and leave the frontend `VITE_API_URL` empty.
3. Create an admin: `ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-passw0rd' npm --prefix server run seed:admin`
4. AWS bucket (once): follow docs/AWS_SETUP.md steps 1-4 and 6. CORS file is already localhost-only.
5. Check S3: `npm --prefix server run s3:check`
6. Start (two terminals): `npm run dev:server` and `npm run dev`
7. Open http://localhost:5173, log in as the admin, menu > "Video uploads".

If an upload says "Network error", the bucket CORS is wrong: the origin must be exactly `http://localhost:5173` (not 127.0.0.1).

## Phase 7: playback needs nothing extra
ffprobe (used to verify videos) is installed with `npm run install:all` (`@ffprobe-installer/ffprobe`). Upload a video, then in `/admin/videos` press **Verify**, **Turn on**, **Publish**; it then appears under *Available* and plays at `/watch/:id`. If your bucket is private (it should be), no extra CORS is needed for playback.
