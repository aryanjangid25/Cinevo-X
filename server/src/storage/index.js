import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  GetPublicAccessBlockCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { getSignedUrl as getCloudFrontSignedUrl } from '@aws-sdk/cloudfront-signer'
import { HttpError } from '../utils/httpError.js'
import { isStorageConfigured, publicAccount } from './config.js'
import { createDriveClient } from './drive.js'

export function defaultClientFactory(account) {
  return new S3Client({
    region: account.region,
    credentials: { accessKeyId: account.accessKeyId, secretAccessKey: account.secretAccessKey },
    ...(account.endpoint ? { endpoint: account.endpoint } : {}),
    forcePathStyle: account.forcePathStyle,
    // Without this the SDK bakes a checksum of an EMPTY body into presigned URLs, and S3 then rejects the
    // browser's real upload. We verify size after upload instead.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 3,
  })
}

const isCode = (err, ...codes) => codes.includes(err?.name) || codes.includes(err?.Code) || codes.includes(err?.code)

// Turns AWS SDK failures into safe API errors. Raw AWS messages can name buckets and ARNs, so they are
// logged on the server only.
export function mapS3Error(err, action = 'complete that storage request') {
  if (err instanceof HttpError) return err
  if (isCode(err, 'NoSuchUpload')) return new HttpError(410, 'This upload session has expired or was cancelled. Cancel it and start again.')
  if (isCode(err, 'NoSuchBucket')) return new HttpError(502, 'The storage bucket does not exist. Check the bucket name in the server settings.')
  if (isCode(err, 'AccessDenied', 'Forbidden', 'InvalidAccessKeyId', 'SignatureDoesNotMatch', 'ExpiredToken')) {
    return new HttpError(502, 'Storage rejected the request. Check the AWS credentials and IAM permissions for this account.')
  }
  console.error(`S3 error while trying to ${action}: ${err?.name ?? 'Error'}: ${err?.message ?? err}`)
  return new HttpError(502, `Storage service error (${err?.name ?? 'unknown'}). Try again in a moment.`)
}

export function createStorage(storageConfig, { clientFactory = defaultClientFactory, driveClientFactory = createDriveClient } = {}) {
  const accounts = new Map(storageConfig.accounts.map((a) => [a.id, a]))
  const clients = new Map()
  let driveClient // lazy: only ever one Drive account ("drive"), built on first use
  const drive = () => (driveClient ??= driveClientFactory(accounts.get('drive')))

  const ready = (id) => accounts.get(id)?.status === 'ready'
  // S3-only operations (presign, multipart upload, bucket listing, delete). A Drive-backed account has no
  // bucket or credentials to build an S3Client from, so these fail clearly instead of silently.
  const need = (id) => {
    const account = accounts.get(id)
    if (!account || account.status !== 'ready') {
      const why = account?.status === 'disabled' ? 'is disabled' : account?.status === 'misconfigured' ? 'is misconfigured' : 'is not configured'
      throw new HttpError(409, `Storage account "${id}" ${why}.`)
    }
    if (account.type === 'drive') throw new HttpError(400, 'This operation is not supported for a Google Drive storage account.')
    if (!clients.has(id)) clients.set(id, clientFactory(account))
    return { account, client: clients.get(id) }
  }

  // Runs one S3 call and converts failures.
  const send = async (id, command, action) => {
    const { client } = need(id)
    try { return await client.send(command) } catch (err) { throw mapS3Error(err, action) }
  }
  const presign = async (id, command, { signHeaders = [] } = {}) => {
    const { client } = need(id)
    const expiresIn = storageConfig.presignTtlSeconds
    try {
      const url = await getSignedUrl(client, command, { expiresIn, ...(signHeaders.length ? { signableHeaders: new Set(signHeaders) } : {}) })
      return { url, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() }
    } catch (err) { throw mapS3Error(err, 'sign an upload URL') }
  }

  return {
    config: storageConfig,
    isConfigured: () => isStorageConfigured(storageConfig),
    isReady: ready,
    accountConfig: (id) => accounts.get(id) ?? null,
    publicAccounts: () => storageConfig.accounts.map(publicAccount),

    // Picks where a new upload goes. An explicit choice is honoured or rejected (never silently replaced);
    // otherwise the configured strategy picks among accounts that are ready and have room, so a missing
    // Account 2 simply means everything goes to Account 1.
    // `usage` maps account id -> bytes already used or reserved.
    choose({ accountId, fileSize, usage = new Map() }) {
      const room = (a) => !a.limitBytes || (usage.get(a.id) ?? 0) + fileSize <= a.limitBytes
      if (accountId) {
        const { account } = need(accountId)
        if (!room(account)) throw new HttpError(409, `Storage account "${accountId}" has no room left for this file (limit reached).`)
        return account
      }
      // Drive is never auto-picked for a new upload: videos land there by registering a pasted link
      // (createVideoAsset), not through the multipart/single upload flow this method serves.
      const candidates = storageConfig.accounts.filter((a) => a.status === 'ready' && a.type !== 'drive' && room(a))
      if (!candidates.length) {
        throw new HttpError(this.isConfigured() ? 409 : 503, this.isConfigured()
          ? 'No storage account has room left for this file. Free up space or raise the storage limit.'
          : 'Video storage is not configured on the server.')
      }
      if (storageConfig.strategy === 'least-used') {
        const share = (a) => (a.limitBytes ? (usage.get(a.id) ?? 0) / a.limitBytes : 0)
        return [...candidates].sort((a, b) => share(a) - share(b) || (usage.get(a.id) ?? 0) - (usage.get(b.id) ?? 0))[0]
      }
      return candidates.find((a) => a.id === storageConfig.defaultAccountId) ?? candidates[0]
    },

    presignPut: (id, { key, contentType }) =>
      presign(id, new PutObjectCommand({ Bucket: need(id).account.bucket, Key: key, ContentType: contentType }), { signHeaders: ['content-type'] }),

    // --- Playback (Phase 7) -------------------------------------------------------------------------
    // Temporary signed GET link straight to S3. S3 itself answers HTTP Range requests, so seeking works.
    // The link stops working at `expiresAt`; the permanent object URL is never handed out.
    async presignGet(id, { key, contentType, ttlSeconds = storageConfig.playbackTtlSeconds }) {
      const { client, account } = need(id)
      try {
        const url = await getSignedUrl(client, new GetObjectCommand({
          Bucket: account.bucket,
          Key: key,
          ResponseContentType: contentType,
          ResponseContentDisposition: 'inline',
          ResponseCacheControl: 'private, no-store',
        }), { expiresIn: ttlSeconds })
        return { url, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() }
      } catch (err) { throw mapS3Error(err, 'sign a playback URL') }
    },

    // A temporary way for THIS SERVER to read a file (used by verification): { url, headers? }.
    async readSource(id, { key, contentType, ttlSeconds }) {
      if (accounts.get(id)?.type === 'drive') return drive().readSource(key)
      return this.presignGet(id, { key, contentType, ttlSeconds })
    },

    hasCloudFront: (id) => accounts.get(id)?.cloudfront?.status === 'ready',

    // Signed CloudFront link (canned policy: valid until `expiresAt`). Only for accounts with CloudFront configured.
    signCloudFront(id, { key, ttlSeconds = storageConfig.playbackTtlSeconds }) {
      const cf = accounts.get(id)?.cloudfront
      if (cf?.status !== 'ready') throw new HttpError(409, `CloudFront is not configured for storage account "${id}".`)
      const expires = new Date(Date.now() + ttlSeconds * 1000)
      const path = key.split('/').map(encodeURIComponent).join('/')
      const url = getCloudFrontSignedUrl({ url: `https://${cf.domain}/${path}`, keyPairId: cf.keyPairId, privateKey: cf.privateKey, dateLessThan: expires })
      return { url, expiresAt: expires.toISOString() }
    },

    // A (possibly partial) read of an object for the streaming proxy. `range` is an HTTP Range value like "bytes=0-99".
    // Returns the body stream plus the headers needed to answer the viewer; nothing is buffered in memory.
    async getObject(id, { key, range }) {
      if (accounts.get(id)?.type === 'drive') return drive().getObject(key, range)
      const out = await send(id, new GetObjectCommand({ Bucket: need(id).account.bucket, Key: key, Range: range }), 'read a video file')
      return { body: out.Body, contentLength: Number(out.ContentLength), contentRange: out.ContentRange, contentType: out.ContentType }
    },

    async createMultipart(id, { key, contentType }) {
      const out = await send(id, new CreateMultipartUploadCommand({ Bucket: need(id).account.bucket, Key: key, ContentType: contentType }), 'start an upload')
      if (!out.UploadId) throw new HttpError(502, 'Storage did not return an upload id.')
      return out.UploadId
    },

    presignPart: (id, { key, uploadId, partNumber }) =>
      presign(id, new UploadPartCommand({ Bucket: need(id).account.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber })),

    // Parts S3 has actually received (the source of truth for resuming and for completing).
    async listParts(id, { key, uploadId }) {
      const parts = []
      let marker
      do {
        const out = await send(id, new ListPartsCommand({ Bucket: need(id).account.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker, MaxParts: 1000 }), 'list upload parts')
        for (const p of out.Parts ?? []) parts.push({ partNumber: p.PartNumber, size: p.Size, etag: p.ETag })
        marker = out.IsTruncated ? out.NextPartNumberMarker : undefined
      } while (marker)
      return parts
    },

    completeMultipart: (id, { key, uploadId, parts }) =>
      send(id, new CompleteMultipartUploadCommand({
        Bucket: need(id).account.bucket, Key: key, UploadId: uploadId,
        MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }), 'finish an upload'),

    // Missing upload sessions are fine here: the goal is "nothing left behind".
    async abortMultipart(id, { key, uploadId }) {
      try {
        await send(id, new AbortMultipartUploadCommand({ Bucket: need(id).account.bucket, Key: key, UploadId: uploadId }), 'cancel an upload')
      } catch (err) { if (err.status !== 410) throw err }
    },

    // Returns { size, contentType } or null when the object does not exist.
    async head(id, { key }) {
      if (accounts.get(id)?.type === 'drive') return drive().head(key)
      try {
        const out = await need(id).client.send(new HeadObjectCommand({ Bucket: need(id).account.bucket, Key: key }))
        return { size: Number(out.ContentLength), contentType: out.ContentType }
      } catch (err) {
        if (isCode(err, 'NotFound', 'NoSuchKey') || err?.$metadata?.httpStatusCode === 404) return null
        throw mapS3Error(err, 'look up a video file')
      }
    },

    // Deleting a key that is already gone succeeds (S3 semantics), so this is safe to retry.
    // The Drive account only ever has Viewer access to its folder, so there is nothing this app can delete
    // there; removing a Drive-backed video removes just its metadata record (the file stays in Drive).
    deleteObject: (id, { key }) => {
      if (accounts.get(id)?.type === 'drive') return Promise.resolve()
      return send(id, new DeleteObjectCommand({ Bucket: need(id).account.bucket, Key: key }), 'delete a video file')
    },

    // Live usage straight from the bucket (bounded so a huge bucket cannot stall the API).
    async liveUsage(id, { prefix = 'movies/', maxPages = 20 } = {}) {
      let token
      let bytes = 0
      let objects = 0
      let pages = 0
      do {
        const out = await send(id, new ListObjectsV2Command({ Bucket: need(id).account.bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }), 'measure bucket usage')
        for (const o of out.Contents ?? []) { bytes += o.Size ?? 0; objects += 1 }
        token = out.IsTruncated ? out.NextContinuationToken : undefined
        pages += 1
      } while (token && pages < maxPages)
      return { bytes, objects, truncated: Boolean(token) }
    },

    // Connection test for the admin: can we list, start/abort an upload and sign a URL? Is the bucket
    // protected by Block Public Access? Never throws; reports each check separately.
    async probe(id) {
      const checks = {}
      const attempt = async (name, fn) => {
        try { checks[name] = { ok: true, ...(await fn()) } } catch (err) { checks[name] = { ok: false, error: err.message } }
      }
      const { account } = need(id)
      await attempt('listBucket', async () => { await send(id, new ListObjectsV2Command({ Bucket: account.bucket, Prefix: 'movies/', MaxKeys: 1 }), 'list the bucket') })
      await attempt('multipartUpload', async () => {
        const key = `movies/.cineverse-probe/${Date.now()}`
        const uploadId = await this.createMultipart(id, { key, contentType: 'video/mp4' })
        await this.abortMultipart(id, { key, uploadId })
      })
      await attempt('presign', async () => { await this.presignPut(id, { key: 'movies/.cineverse-probe/x', contentType: 'video/mp4' }) })
      try {
        const out = await need(id).client.send(new GetPublicAccessBlockCommand({ Bucket: account.bucket }))
        const c = out.PublicAccessBlockConfiguration ?? {}
        const all = c.BlockPublicAcls && c.IgnorePublicAcls && c.BlockPublicPolicy && c.RestrictPublicBuckets
        checks.blockPublicAccess = { ok: Boolean(all), state: all ? 'fully_enabled' : 'not_fully_enabled' }
      } catch (err) {
        checks.blockPublicAccess = { ok: false, state: isCode(err, 'AccessDenied') ? 'unknown' : 'not_fully_enabled', error: 'Could not read Block Public Access (grant s3:GetBucketPublicAccessBlock or check it in the AWS console).' }
      }
      return { accountId: id, ok: ['listBucket', 'multipartUpload', 'presign'].every((k) => checks[k].ok), checks }
    },
  }
}
