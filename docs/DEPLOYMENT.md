# Deploying Cinevo-X

Order matters: GitHub, Atlas, Render, Vercel, then AWS. Never paste a secret into a file that Git tracks.

## 1. GitHub
Create an **empty** repository (no README) on GitHub, then from the project folder:

    git init -b main
    git add -A
    git status          # no .env file may be listed
    git commit -m "Cinevo-X 1.0"
    git remote add origin https://github.com/YOUR-USER/cineverse.git
    git push -u origin main

Open the **Actions** tab. The CI run includes the MongoDB-backed tests; wait for it to pass before deploying.

## 2. MongoDB Atlas
1. Create a cluster (the free tier is enough) in a region near the API, e.g. Singapore.
2. *Database Access*: add a user with a long generated password and the `readWrite` role on the `cineverse` database only.
3. Copy the *Drivers* connection string. This is `MONGODB_URI`.
4. *Network Access*: add your own IP now (for the admin seed in step 6). Render's addresses come in step 3.

## 3. Backend on Render
1. *New > Blueprint*, choose the repository. `render.yaml` defines the service.
2. Enter `MONGODB_URI`, `TMDB_READ_ACCESS_TOKEN` and `CLIENT_ORIGIN` (your planned Vercel URL; correct it in step 4).
3. In the service page open **Connect > Outbound** and add those IP ranges to Atlas *Network Access*. Do not use `0.0.0.0/0`.
   The ranges are shared with other Render services in the region, so the database password still matters.
4. Redeploy, then open `https://YOUR-API.onrender.com/api/health/ready`. Expect `"database":"connected"`.

## 4. Frontend on Vercel
1. Locally: `node scripts/configure-deploy.mjs https://YOUR-API.onrender.com https://YOUR-SITE.vercel.app`
2. Commit and push the two changed files.
3. In Vercel import the repository. Framework: Vite. Leave `VITE_API_URL` **unset**.
4. Set `CLIENT_ORIGIN` on Render to the exact URL Vercel gave you (no trailing slash). If it differs from step 1, run the script again.
5. Open `https://YOUR-SITE.vercel.app/api/health`. It must return JSON, not the web page.

## 5. Check the client IP (rate limits depend on it)
Requests pass through more than one proxy, and every per-IP limit (including login attempts) depends on `TRUST_PROXY`.
1. On Render set `LOG_CLIENT_IP=true`.
2. Open `/api/health` on the **Vercel** URL and read the `[client-ip]` line in the Render logs (Render's own health checks also print lines; look for yours).
3. `req.ip` should equal your public IP. If it shows a proxy address instead, raise `TRUST_PROXY` by one and repeat.
4. Remove `LOG_CLIENT_IP`.

Limitation: the Render URL stays public. With `TRUST_PROXY` above the number of proxies on that direct path,
someone calling it directly could forge `X-Forwarded-For` and get round the per-IP limits. Repeat the check against
the Render URL with a header (`curl -H "X-Forwarded-For: 1.2.3.4" .../api/health`); `req.ip` should not be `1.2.3.4`.

### Visitor addresses through Vercel
Requests that come through Vercel reach the API from Vercel's addresses, so per-IP limits can be shared by many
visitors. To count each visitor separately, create one long random value and set it as `PROXY_SECRET` in **both**
Vercel (Project > Settings > Environment Variables) and Render, then redeploy both. `middleware.js` then sends the
visitor's address with that secret; the API ignores the address without it. Leave it unset to keep the old behaviour.

## 6. First admin and categories
Run locally, with `server/.env` pointing at the production database:

    npm --prefix server run seed:categories
    ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-passw0rd' npm --prefix server run seed:admin

## 7. AWS
1. Follow [AWS_SETUP.md](AWS_SETUP.md) (private bucket, least-privilege user, lifecycle rule, **budget alert**).
2. Apply CORS again with your site added: `aws s3api put-bucket-cors --bucket YOUR-BUCKET --cors-configuration file://docs/aws/bucket-cors.json`
3. Add the `S3_ACCOUNT1_*` variables on Render and redeploy.
4. Admin > Storage > **Test connection**.
5. Upload a short video you have the rights to (H.264 + AAC MP4), then **Verify**, **Turn on**, **Publish**, and play it on the live site and on a phone.

## Watch Party
No new environment variables. Keep the backend at **one instance**, and deploy it before the frontend.
Details and limitations: [WATCH_PARTY.md](WATCH_PARTY.md).

## Password-reset e-mail
Render's free web services cannot connect to SMTP ports 25, 465 or 587. Use a mail provider that offers port **2525**
(`SMTP_PORT=2525`, `SMTP_SECURE=false`), or a paid Render instance. Without SMTP settings no reset e-mail is sent.
Also set `APP_URL` to your Vercel URL, `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`.

## Free-tier behaviour
A free Render service sleeps when idle, so the first request after a pause is slow. Open the site a minute before a demo.
The rate limiter and cache live in memory and reset on each restart.

## 8. Final verification (on the live site)
- [ ] Register, log out, log in, refresh (still signed in). Also try Safari or an iPhone.
- [ ] Password reset e-mail arrives and the link works
- [ ] Home, Movies, Categories show real TMDB data with posters
- [ ] Search, genre, year and sort filters
- [ ] My List: add, refresh, remove
- [ ] A review: add, edit, delete
- [ ] Admin dashboard works for the admin and is refused for a normal user
- [ ] Upload, verify, publish, play, seek, resume
- [ ] Phone width: navigation, cards, player, fullscreen
- [ ] AWS budget alert confirmed
- [ ] Screenshots saved in `docs/screenshots/` and added to the README
