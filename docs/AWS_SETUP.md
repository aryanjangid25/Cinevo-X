# AWS S3 setup for CineVerse video storage

CineVerse stores video files in **private** S3 buckets. MongoDB only holds metadata. The browser uploads straight to S3
with short-lived signed URLs from the API, so video bytes never pass through (or are stored on) the Node server.

You need one AWS account (Account 1). A second, independent account (Account 2) is optional; if it is missing or
misconfigured the app simply uses Account 1.

> **Rights and cost.** Only upload videos you are allowed to host and stream. Each AWS account has its own free allowance
> or credits, which depend on when and how the account was created, so check your own account's *Billing > Free tier* page.
> Two accounts do **not** mean unlimited free storage, and data transfer out (streaming) is billed separately.
> CineVerse therefore enforces its own soft limit per account (default 5 GB) and you should also set an AWS budget alert (step 6).

Do the following **once per account** (replace names with your own).

## 1. Create a private bucket
S3 > Create bucket. Pick a globally unique name (e.g. `cineverse-videos-yourname-1`) and a region near your users.
Keep **Block all public access = ON** (the default). Do not add a public bucket policy or ACLs. Leave default encryption on.

## 2. Add CORS (so the browser may PUT to the bucket)
`docs/aws/bucket-cors.json` allows only `http://localhost:5173` (local development). When you deploy later (Phase 10), add your Vercel URL to `AllowedOrigins`. Then run:

    aws s3api put-bucket-cors --bucket YOUR-BUCKET --cors-configuration file://docs/aws/bucket-cors.json

Only `PUT` is needed. Part ETags do not have to be exposed because the server asks S3 for the stored parts itself.

## 3. Clean up abandoned uploads automatically

    aws s3api put-bucket-lifecycle-configuration --bucket YOUR-BUCKET --lifecycle-configuration file://docs/aws/bucket-lifecycle.json

Unfinished multipart uploads keep their parts (and bill for them) until aborted. CineVerse aborts them when you cancel or
discard, and this rule is the safety net for tabs closed mid-upload.

## 4. Create a least-privilege IAM user
IAM > Users > Create user (no console access) and attach an inline policy built from `docs/aws/iam-policy.json`
(replace `YOUR-BUCKET-NAME`). It allows only: put/get/delete objects and manage multipart uploads under `movies/*`,
list the `movies/` prefix, and read the bucket's Block Public Access setting. It cannot touch any other bucket, change
bucket policies or make anything public. Then create an **access key** for this user (use case: "application running outside AWS").

## 5. Configure the server
Put the values in `server/.env` locally, or in Render's environment settings (never in Git):

    S3_ACCOUNT1_LABEL=Primary
    S3_ACCOUNT1_REGION=ap-south-1
    S3_ACCOUNT1_BUCKET=cineverse-videos-yourname-1
    S3_ACCOUNT1_ACCESS_KEY_ID=...
    S3_ACCOUNT1_SECRET_ACCESS_KEY=...
    S3_ACCOUNT1_STORAGE_LIMIT_GB=5

Repeat with `S3_ACCOUNT2_*` for a second account. Then verify (lists, starts and cancels a throw-away upload, checks signing and Block Public Access):

    npm --prefix server run s3:check

or use **Test connection** on the admin page `/admin/videos`.

Choosing where uploads go: the admin can pick an account per upload; "Automatic" follows `S3_STORAGE_STRATEGY`
(`default` = `S3_DEFAULT_ACCOUNT` first, then the other; `least-used` = the account with the lowest share of its limit).
Accounts that are full, unavailable, misconfigured or switched off (`S3_ACCOUNT2_ENABLED=false`) are skipped.

## 6. Billing alerts (do this before uploading anything)
Billing alerts live in your AWS account and cannot be created by the application (its IAM user must not have billing rights).
Console: Billing and Cost Management > Budgets > Create budget > Cost budget, with alerts at 80% actual and 100% forecast.
Or with the CLI (edit the amount and e-mail address first):

    aws budgets create-budget --account-id YOUR_ACCOUNT_ID \
      --budget file://docs/aws/budget.json --notifications-with-subscribers file://docs/aws/budget-notifications.json

Do this in **each** AWS account. In Billing preferences also turn on "Receive Free Tier usage alerts" if your account offers it.

## 7. (Optional) CloudFront for playback
Playback works without this: by default viewers get a short-lived **signed S3 URL**. CloudFront adds caching and lower latency. CloudFront belongs to one AWS account, so each storage account configures its own distribution.

1. **Origin access control (OAC):** create a CloudFront distribution whose origin is the *private* bucket, with an OAC, and apply the bucket policy CloudFront suggests (allow `cloudfront.amazonaws.com` to `s3:GetObject`, scoped to that distribution). The bucket stays private.
2. **Signed URLs:** create a key pair (`openssl genrsa -out private.pem 2048` then `openssl rsa -pubout -in private.pem -out public.pem`), upload `public.pem` as a CloudFront **public key**, put it in a **key group**,
   and set that key group as the **trusted key group** on the distribution's default behaviour with **Restrict viewer access = Yes**.
3. **Methods and range requests:** allow `GET, HEAD`; use a cache policy that forwards the `Range` header or the managed *CachingOptimized* policy (CloudFront supports range requests natively).
4. **Configure the server** (per account):
   `S3_ACCOUNT1_CLOUDFRONT_DOMAIN=d1234abcd.cloudfront.net`, `S3_ACCOUNT1_CLOUDFRONT_KEY_PAIR_ID=<the public key ID, e.g. K2JCJMDEHXQW5F>`,
   `S3_ACCOUNT1_CLOUDFRONT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"` (one line, `\n` for line breaks; the private key never leaves the server).
5. Press **Verify** on a video: when CloudFront is configured, verification also fetches the file *through CloudFront*, so a broken distribution shows up as a failed check instead of a broken player.

A half-filled CloudFront setting is ignored (viewers get signed S3 URLs and uploads keep working); the problems are listed in the storage status. Force signed S3 URLs with `PLAYBACK_DELIVERY=signed`.
The browser plays signed S3 / CloudFront links directly, so **no extra bucket CORS is needed for playback** (subtitles are served by the API). Do not make the bucket public.

## Security notes
- Keys exist only in server environment variables; no API response contains them (covered by tests).
- Signed URLs expire after `S3_PRESIGN_TTL_SECONDS` (default 15 minutes) and are generated per part only when needed.
  The server chooses every object key (`movies/<tmdbId>/<random>/<clean name>`); the browser cannot write anywhere else.
- Single-request uploads sign the `Content-Type`, and every finished upload is size-checked against `HeadObject`; a mismatch deletes the file.
- Deleting a video removes the S3 object first and the database record second, and only in the bucket configured for that account.
- Rotate access keys if they were ever pasted anywhere public. Never commit `server/.env`.
