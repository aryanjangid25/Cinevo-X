// Reads the S3 storage settings from environment variables. Two independent AWS accounts are supported
// (slots `account1` and `account2`); each has its own credentials, bucket, region and soft storage limit.
// Nothing here ever throws because an account is missing or half-configured: that account is marked
// unavailable (with the reasons) and the rest of the application keeps working.
//
// A third, optional account ("drive") is a read-only Google Drive folder instead of an S3 bucket - see
// ./drive.js. It is appended to the same `accounts` list so the admin API, storedInConfiguredBucket() and
// the public account listing all treat it the same way; only upload-related features (ACCOUNT_SLOTS,
// S3_DEFAULT_ACCOUNT, the `choose()` strategy) deliberately exclude it, since videos on Drive are
// registered by pasting a link, never uploaded through this app.

import { loadDriveAccount } from './drive.js'

const GB = 1024 ** 3
const MB = 1024 ** 2

export const ACCOUNT_SLOTS = ['account1', 'account2']
export const STRATEGIES = ['default', 'least-used']
export const PLAYBACK_DELIVERIES = ['auto', 'signed', 'proxy']

const BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/
const REGION = /^[a-z]{2}(-[a-z]+)+-\d+$/ // Backblaze uses e.g. us-west-004
const CF_DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i

const clampInt = (value, fallback, { min, max }) => {
  const n = Number(value)
  if (!Number.isFinite(n) || value === '' || value === undefined) return fallback
  return Math.min(max, Math.max(min, Math.floor(n)))
}

function readAccount(id, index, env) {
  const p = `S3_ACCOUNT${index + 1}_`
  const get = (name) => (env[`${p}${name}`] ?? '').trim()
  const bucket = get('BUCKET')
  const region = get('REGION')
  const accessKeyId = get('ACCESS_KEY_ID')
  const secretAccessKey = get('SECRET_ACCESS_KEY')
  const declared = Boolean(bucket || region || accessKeyId || secretAccessKey)

  const problems = []
  if (declared) {
    if (!bucket) problems.push(`${p}BUCKET is missing`)
    else if (!BUCKET_NAME.test(bucket)) problems.push(`${p}BUCKET is not a valid S3 bucket name`)
    if (!region) problems.push(`${p}REGION is missing`)
    else if (!REGION.test(region)) problems.push(`${p}REGION is not a valid AWS region (e.g. ap-south-1)`)
    if (!accessKeyId) problems.push(`${p}ACCESS_KEY_ID is missing`)
    if (!secretAccessKey) problems.push(`${p}SECRET_ACCESS_KEY is missing`)
  }

  // Soft limit that Cinevo-X enforces itself. AWS free allowances differ by account age and plan, so the
  // default is deliberately small; 0 means "no Cinevo-X-side limit" (AWS billing still applies).
  const limitGb = get('STORAGE_LIMIT_GB') === '' ? 5 : Number(get('STORAGE_LIMIT_GB'))
  if (!Number.isFinite(limitGb) || limitGb < 0) problems.push(`${p}STORAGE_LIMIT_GB must be a number of GB (0 = no limit)`)

  // Optional CloudFront distribution in front of this account's bucket (signed URLs, Phase 7).
  // CloudFront is per AWS account, so each account has its own domain and signing key.
  const cfDomain = get('CLOUDFRONT_DOMAIN').replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  const cfKeyPairId = get('CLOUDFRONT_KEY_PAIR_ID')
  const cfPrivateKey = get('CLOUDFRONT_PRIVATE_KEY').replace(/\\n/g, '\n') // allow "\n" inside a one-line env value
  const cfDeclared = Boolean(cfDomain || cfKeyPairId || cfPrivateKey)
  const cfProblems = []
  if (cfDeclared) {
    if (!cfDomain) cfProblems.push(`${p}CLOUDFRONT_DOMAIN is missing`)
    else if (!CF_DOMAIN.test(cfDomain)) cfProblems.push(`${p}CLOUDFRONT_DOMAIN is not a valid domain name`)
    if (!cfKeyPairId) cfProblems.push(`${p}CLOUDFRONT_KEY_PAIR_ID is missing`)
    if (!cfPrivateKey) cfProblems.push(`${p}CLOUDFRONT_PRIVATE_KEY is missing`)
    else if (!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(cfPrivateKey)) cfProblems.push(`${p}CLOUDFRONT_PRIVATE_KEY must be a PEM private key`)
  }
  const cloudfront = {
    status: !cfDeclared ? 'not_configured' : cfProblems.length ? 'misconfigured' : 'ready',
    problems: cfProblems,
    domain: cfDomain,
    keyPairId: cfKeyPairId,
    privateKey: cfPrivateKey, // secret: stays in this object only
  }

  let status = 'not_configured'
  if (declared) {
    if (get('ENABLED').toLowerCase() === 'false') status = 'disabled'
    else status = problems.length ? 'misconfigured' : 'ready'
  }

  return {
    id,
    label: get('LABEL') || `AWS account ${index + 1}`,
    status,
    problems,
    region,
    bucket,
    endpoint: get('ENDPOINT'), // optional: S3-compatible endpoints (MinIO, LocalStack) for local testing
    forcePathStyle: get('FORCE_PATH_STYLE').toLowerCase() === 'true' || Boolean(get('ENDPOINT')),
    limitBytes: Number.isFinite(limitGb) && limitGb > 0 ? Math.floor(limitGb * GB) : 0,
    // Secrets stay in this object only; publicAccount() is what may leave the server.
    accessKeyId,
    secretAccessKey,
    cloudfront,
  }
}

export function loadStorageConfig(env = process.env) {
  const strategy = (env.S3_STORAGE_STRATEGY || 'default').trim().toLowerCase()
  if (!STRATEGIES.includes(strategy)) throw new Error(`S3_STORAGE_STRATEGY must be one of: ${STRATEGIES.join(', ')}.`)
  const defaultAccountId = (env.S3_DEFAULT_ACCOUNT || 'account1').trim().toLowerCase()
  if (!ACCOUNT_SLOTS.includes(defaultAccountId)) throw new Error(`S3_DEFAULT_ACCOUNT must be one of: ${ACCOUNT_SLOTS.join(', ')}.`)

  // How viewers receive video (Phase 7). `auto` = CloudFront when the account has it, else a signed S3 URL;
  // `signed` = always a signed S3 URL; `proxy` = stream through this API (needs no bucket CORS, but video bytes
  // then pass through the server).
  const playbackDelivery = (env.PLAYBACK_DELIVERY || 'auto').trim().toLowerCase()
  if (!PLAYBACK_DELIVERIES.includes(playbackDelivery)) throw new Error(`PLAYBACK_DELIVERY must be one of: ${PLAYBACK_DELIVERIES.join(', ')}.`)

  const thresholdMb = clampInt(env.S3_MULTIPART_THRESHOLD_MB, 100, { min: 5, max: 4096 }) // single PUT limit is 5 GB
  return {
    accounts: [...ACCOUNT_SLOTS.map((id, i) => readAccount(id, i, env)), loadDriveAccount(env)],
    defaultAccountId,
    strategy,
    partSizeBytes: clampInt(env.S3_PART_SIZE_MB, 16, { min: 5, max: 512 }) * MB, // S3 minimum part size is 5 MB
    multipartThresholdBytes: thresholdMb * MB,
    maxFileBytes: clampInt(env.S3_MAX_FILE_GB, 10, { min: 1, max: 5000 }) * GB,
    presignTtlSeconds: clampInt(env.S3_PRESIGN_TTL_SECONDS, 900, { min: 60, max: 3600 }),
    playbackDelivery,
    // Lifetime of a playback link. The player quietly fetches a new one when it expires, so shorter is safer.
    playbackTtlSeconds: clampInt(env.PLAYBACK_URL_TTL_SECONDS, 7200, { min: 120, max: 21_600 }),
    alertPercent: clampInt(env.STORAGE_ALERT_PERCENT, 80, { min: 1, max: 99 }),
  }
}

// What the API may show about an account: never credentials.
export const publicAccount = (a) => ({
  id: a.id,
  label: a.label,
  status: a.status,
  problems: a.problems,
  region: a.region || null,
  bucket: a.bucket || null,
  limitBytes: a.limitBytes,
  // CloudFront is optional: if it is half-configured it is skipped (signed S3 URLs are used) and the problems are listed.
  cloudfront: { status: a.cloudfront.status, problems: a.cloudfront.problems, domain: a.cloudfront.domain || null },
})

export const isStorageConfigured = (storageConfig) => storageConfig.accounts.some((a) => a.status === 'ready')
