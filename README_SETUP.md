# Google Drive video source — patch for Cinevo-X

Ye patch tumhare Cinevo-X repo me Google Drive ko ek naya "storage account" (`drive`) ke
roop me add karta hai, taaki admin panel me video register karte waqt Drive link paste
kiya ja sake aur video `/api/stream` proxy se seek/skip support ke saath play ho.

## Option A (recommended): patch file apply karo

Apne local Cinevo-X repo me (jahan tumhara `.git` folder hai), terminal kholo:

```bash
cd path/to/Cinevo-X

# pehle check karo ki clean apply hoga
git apply --check google-drive-integration.patch

# sab theek hai to apply karo
git apply google-drive-integration.patch

# naya drive.js alag se hai (patch isme automatically bana dega agar git version purani
# na ho; agar upar wala command "patch does not apply" de to neeche diya drive.js
# manually server/src/storage/drive.js pe copy kar do)
```

Phir dependency install karo:
```bash
cd server
npm install
```

(`npm install` is zip me diye `package.json`/`package-lock.json` ko use karega, jisme
`google-auth-library` already add hai.)

## Option B: files directly copy karo

Agar patch apply na ho (conflict ki wajah se, agar tumne beech me khud bhi kuch badla ho),
to is zip ke andar jo files hain unhe seedha apne repo me waisi hi directory structure
mein copy-paste kar do (overwrite karte hue):

- server/package.json
- server/package-lock.json
- server/src/controllers/videoAssetController.js
- server/src/services/playback.js
- server/src/storage/config.js
- server/src/storage/index.js
- server/src/storage/drive.js   <- NAYI FILE
- server/test/storage.test.js

Phir:
```bash
cd server
npm install
```

## Verify

```bash
cd server
node --test test/storage.test.js
```
33 tests pass hone chahiye.

## Env vars (Render dashboard ya server/.env)

```
GOOGLE_SERVICE_ACCOUNT_EMAIL=cinevo-drive-reader@cinevo-x.iam.gserviceaccount.com
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY=<JSON key file ka poora private_key>
GOOGLE_DRIVE_FOLDER_ID=1F7QUcU9smL_l8rEEs2wciSKLo84TsYDw
```

## Admin se video register karne ka tareeka (abhi ke liye, UI update hone tak)

`POST /api/video-assets` pe (admin token ke saath) ye body bhejo:

```json
{
  "movie": "<movie's MongoDB _id>",
  "fileName": "My Movie.mp4",
  "fileSize": 0,
  "contentType": "video/mp4",
  "storage": {
    "accountId": "drive",
    "bucket": "drive",
    "objectKey": "https://drive.google.com/file/d/<FILE_ID>/view"
  }
}
```
(`objectKey` me poora Drive link ya sirf file ID, dono chalega — server khud ID nikaal lega.)

Phir normal flow: `POST /api/video-assets/:id/verify` → `PATCH /api/video-assets/:id` me
`isActive: true` set karo.

Ye abhi sirf **API-level** hai — admin panel ke frontend form me "Drive link" field add karna
abhi baaki hai (agla step).
