// Google Drive as a read-only video source ("storage account" id "drive").
//
// A service account (its own Google identity, not a person's login) is given Viewer access to ONE Drive
// folder. Videos registered against this account are streamed straight from Drive through our own
// /api/stream proxy (see services/playback.js), so PLAYBACK_DELIVERY=signed/cloudfront never apply to them
// and no bucket, multipart upload or presigned URL exists for this "account" - only `head` (metadata) and
// `getObject` (range read) are supported, which is all the proxy path needs.
import { JWT } from 'google-auth-library'
import { HttpError } from '../utils/httpError.js'

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly'
const FILES_API = 'https://www.googleapis.com/drive/v3/files'

// Accepts a raw Drive file id, or any of the common link shapes a person pastes from "Share" / the address
// bar, and returns just the id. Unrecognised input is returned unchanged (and will simply 404 against Drive,
// which is a clearer error than guessing wrong).
export function extractDriveFileId(input) {
  const v = String(input ?? '').trim()
  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/, // https://drive.google.com/file/d/<id>/view
    /[?&]id=([a-zA-Z0-9_-]{10,})/, // https://drive.google.com/open?id=<id>  or  ...&id=<id>
    /\/folders\/([a-zA-Z0-9_-]{10,})/, // folder links, in case one is pasted by mistake
  ]
  for (const re of patterns) {
    const m = re.exec(v)
    if (m) return m[1]
  }
  return v
}

// Reads GOOGLE_* env vars into an account object with the same shape createStorage() expects (bucket,
// region, limitBytes, cloudfront, ...), so the rest of the storage module, the admin API and
// storedInConfiguredBucket() all work on it unchanged. `bucket` is the fixed literal "drive": there is no
// real bucket, but VideoAsset.storage.bucket is required, and this is what an admin must send back so a
// record can only ever point at THIS account's folder, never somewhere unconfigured.
export function loadDriveAccount(env = process.env) {
  const email = (env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '').trim()
  const privateKey = (env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim()
  const folderId = extractDriveFileId(env.GOOGLE_DRIVE_FOLDER_ID || '')
  const declared = Boolean(email || privateKey || folderId)

  const problems = []
  if (declared) {
    if (!email) problems.push('GOOGLE_SERVICE_ACCOUNT_EMAIL is missing')
    else if (!/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/i.test(email)) problems.push('GOOGLE_SERVICE_ACCOUNT_EMAIL does not look like a service account email')
    if (!privateKey) problems.push('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY is missing')
    else if (!/-----BEGIN PRIVATE KEY-----/.test(privateKey)) problems.push('GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY must be a PEM private key')
    if (!folderId) problems.push('GOOGLE_DRIVE_FOLDER_ID is missing')
  }

  const limitGb = env.GOOGLE_DRIVE_STORAGE_LIMIT_GB === undefined || env.GOOGLE_DRIVE_STORAGE_LIMIT_GB === '' ? 0 : Number(env.GOOGLE_DRIVE_STORAGE_LIMIT_GB)
  if (!Number.isFinite(limitGb) || limitGb < 0) problems.push('GOOGLE_DRIVE_STORAGE_LIMIT_GB must be a number of GB (0 = no Cinevo-X-side limit)')

  let status = 'not_configured'
  if (declared) {
    if ((env.GOOGLE_DRIVE_ENABLED || '').toLowerCase() === 'false') status = 'disabled'
    else status = problems.length ? 'misconfigured' : 'ready'
  }

  return {
    id: 'drive',
    type: 'drive',
    label: env.GOOGLE_DRIVE_LABEL || 'Google Drive',
    status,
    problems,
    region: null,
    bucket: 'drive', // fixed literal; see comment above
    endpoint: null,
    forcePathStyle: false,
    limitBytes: Number.isFinite(limitGb) && limitGb > 0 ? Math.floor(limitGb * 1024 ** 3) : 0,
    accessKeyId: null,
    secretAccessKey: null,
    cloudfront: { status: 'not_configured', problems: [] },
    // Drive-specific, used only by createDriveClient():
    email,
    privateKey,
    folderId,
  }
}

const isNotFound = (status) => status === 404
const isForbidden = (status) => status === 401 || status === 403

function mapDriveError(status, body, action) {
  console.error(`DRIVE-DEBUG ${status} (${action}): ${body}`.slice(0, 2000))
  if (isNotFound(status)) return new HttpError(400, 'No file exists at that Google Drive link/ID, or it is outside the configured folder.')
  if (isForbidden(status)) return new HttpError(502, 'Google Drive rejected the request. Check that the folder is shared with the service account as Viewer.')
  console.error(`Google Drive error while trying to ${action}: HTTP ${status} ${body}`.slice(0, 2000))
  return new HttpError(502, `Google Drive service error (HTTP ${status}). Try again in a moment.`)
}

// One client per configured drive account (there is only ever one: "drive"). Mints and caches its own
// access token (google-auth-library refreshes it automatically before it expires).
export function createDriveClient(account) {
  if (!account || account.status !== 'ready') {
    return {
      async head() { throw new HttpError(409, 'Google Drive storage is not configured.') },
      async getObject() { throw new HttpError(409, 'Google Drive storage is not configured.') },
      async readSource() { throw new HttpError(409, 'Google Drive storage is not configured.') },
    }
  }

  const jwt = new JWT({ email: account.email, key: account.privateKey, scopes: [DRIVE_SCOPE] })
  const authHeader = async () => {
    const { Authorization } = await jwt.getRequestHeaders()
    return Authorization
  }

  return {
    // Metadata lookup used both to register a video (createVideoAsset -> storage.head) and to serve
    // HEAD /api/stream. Confirms the file is inside the configured folder, so a service account that can
    // technically see other files it was shared on can never be used to stream them through this app.
    async head(fileId) {
      const auth = await authHeader()
      const url = `${FILES_API}/${encodeURIComponent(fileId)}?fields=id,name,size,mimeType,parents,trashed&supportsAllDrives=true`
      const res = await fetch(url, { headers: { Authorization: auth } })
      if (!res.ok) {
        if (isNotFound(res.status)) return null
        throw mapDriveError(res.status, await res.text().catch(() => ''), 'look up a video file')
      }
      const meta = await res.json()
      if (meta.trashed) return null
      if (account.folderId && !(meta.parents || []).includes(account.folderId)) return null
      return { size: Number(meta.size ?? 0), contentType: meta.mimeType || 'video/mp4', name: meta.name }
    },

    // Where verification reads the file from: Drive has no signed links, so this is the API URL plus the
    // header that authorises it. Server-side only - never send it to a browser.
    async readSource(fileId) {
      return { url: `${FILES_API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, headers: { Authorization: await authHeader() } }
    },

    // A (possibly partial) read of a Drive file for the streaming proxy, mirroring storage.getObject()'s
    // shape exactly (body/contentLength/contentRange/contentType) so streamController.js needs no changes.
    async getObject(fileId, range) {
      const auth = await authHeader()
      const url = `${FILES_API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`
      const res = await fetch(url, { headers: { Authorization: auth, ...(range ? { Range: range } : {}) } })
      if (!res.ok || !res.body) throw mapDriveError(res.status, await res.text().catch(() => ''), 'read a video file')
      return {
        body: res.body,
        contentLength: Number(res.headers.get('content-length')),
        contentRange: res.headers.get('content-range') || undefined,
        contentType: res.headers.get('content-type') || 'video/mp4',
      }
    },
  }
}
