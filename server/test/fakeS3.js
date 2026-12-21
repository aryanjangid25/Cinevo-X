// In-memory stand-in for S3, plugged in below the AWS SDK client (client.send is replaced), so the real SDK
// still signs real presigned URLs while no network is used. `browserPut` plays the part of the browser
// uploading to a presigned URL, and checks the URL the way S3 would.
import { S3Client } from '@aws-sdk/client-s3'

const awsError = (name, status = 400) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } })

export function createFakeS3() {
  const objects = new Map() // `${bucket}/${key}` -> { size, contentType }
  const sessions = new Map() // uploadId -> { bucket, key, parts: Map<number,{size,etag}> }
  const calls = []
  let next = 1
  const fail = new Map() // command name -> error to throw once

  function handle(account, cmd) {
    const name = cmd.constructor.name
    const i = cmd.input
    calls.push({ name, account: account.id, input: i })
    if (fail.has(name)) { const e = fail.get(name); fail.delete(name); throw e }
    switch (name) {
      case 'CreateMultipartUploadCommand': {
        const uploadId = `upload-${next++}`
        sessions.set(uploadId, { bucket: i.Bucket, key: i.Key, contentType: i.ContentType, parts: new Map() })
        return { UploadId: uploadId }
      }
      case 'ListPartsCommand': {
        const s = sessions.get(i.UploadId)
        if (!s) throw awsError('NoSuchUpload', 404)
        return { Parts: [...s.parts].map(([PartNumber, p]) => ({ PartNumber, Size: p.size, ETag: p.etag })).sort((a, b) => a.PartNumber - b.PartNumber), IsTruncated: false }
      }
      case 'CompleteMultipartUploadCommand': {
        const s = sessions.get(i.UploadId)
        if (!s) throw awsError('NoSuchUpload', 404)
        let size = 0
        for (const p of i.MultipartUpload.Parts) {
          const have = s.parts.get(p.PartNumber)
          if (!have || have.etag !== p.ETag) throw awsError('InvalidPart')
          size += have.size
        }
        objects.set(`${s.bucket}/${s.key}`, { size, contentType: s.contentType })
        sessions.delete(i.UploadId)
        return {}
      }
      case 'AbortMultipartUploadCommand':
        if (!sessions.delete(i.UploadId)) throw awsError('NoSuchUpload', 404)
        return {}
      case 'HeadObjectCommand': {
        const o = objects.get(`${i.Bucket}/${i.Key}`)
        if (!o) throw awsError('NotFound', 404)
        return { ContentLength: o.size, ContentType: o.contentType }
      }
      case 'DeleteObjectCommand':
        objects.delete(`${i.Bucket}/${i.Key}`)
        return {}
      case 'ListObjectsV2Command': {
        const Contents = [...objects].filter(([k]) => k.startsWith(`${i.Bucket}/${i.Prefix ?? ''}`)).map(([k, o]) => ({ Key: k, Size: o.size }))
        return { Contents, IsTruncated: false }
      }
      case 'GetPublicAccessBlockCommand':
        return { PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true } }
      default:
        throw new Error(`FakeS3: unsupported command ${name}`)
    }
  }

  // What the browser does with a presigned URL. Returns the ETag for parts.
  function browserPut(signed, { size, headers = {} }) {
    const url = new URL(signed.url)
    const q = url.searchParams
    if (!q.get('X-Amz-Signature')) throw awsError('SignatureDoesNotMatch', 403)
    if (new Date(signed.expiresAt) < new Date()) throw awsError('ExpiredToken', 403)
    const signedHeaders = (q.get('X-Amz-SignedHeaders') ?? '').split(';')
    if (signedHeaders.includes('content-type') && !headers['Content-Type']) throw awsError('SignatureDoesNotMatch', 403)
    // virtual-hosted style: bucket in the host; path style: bucket first in the path
    const pathStyle = !url.hostname.endsWith('.amazonaws.com')
    const [bucket, key] = pathStyle
      ? [url.pathname.split('/')[1], decodeURIComponent(url.pathname.split('/').slice(2).join('/'))]
      : [url.hostname.split('.s3')[0], decodeURIComponent(url.pathname.slice(1))]
    const uploadId = q.get('uploadId')
    if (uploadId) {
      const s = sessions.get(uploadId)
      if (!s || s.bucket !== bucket || s.key !== key) throw awsError('NoSuchUpload', 404)
      const etag = `"etag-${uploadId}-${q.get('partNumber')}-${size}"`
      s.parts.set(Number(q.get('partNumber')), { size, etag })
      return etag
    }
    objects.set(`${bucket}/${key}`, { size, contentType: headers['Content-Type'] })
    return '"single"'
  }

  const clientFactory = (account) => {
    const client = new S3Client({
      region: account.region,
      credentials: { accessKeyId: account.accessKeyId, secretAccessKey: account.secretAccessKey },
      forcePathStyle: account.forcePathStyle,
      ...(account.endpoint ? { endpoint: account.endpoint } : {}),
      requestChecksumCalculation: 'WHEN_REQUIRED',
    })
    client.send = async (cmd) => handle(account, cmd)
    return client
  }

  return {
    objects, sessions, calls, clientFactory, browserPut, awsError,
    failNext: (commandName, error) => fail.set(commandName, error),
    callsTo: (commandName) => calls.filter((c) => c.name === commandName),
    expireSession: (uploadId) => sessions.delete(uploadId),
  }
}

export const ENV_ACCOUNT1 = {
  S3_ACCOUNT1_BUCKET: 'cineverse-videos-one', S3_ACCOUNT1_REGION: 'ap-south-1',
  S3_ACCOUNT1_ACCESS_KEY_ID: 'AKIATESTACCOUNT1', S3_ACCOUNT1_SECRET_ACCESS_KEY: 'secret-one-DO-NOT-LEAK',
}
export const ENV_ACCOUNT2 = {
  S3_ACCOUNT2_BUCKET: 'cineverse-videos-two', S3_ACCOUNT2_REGION: 'us-east-1',
  S3_ACCOUNT2_ACCESS_KEY_ID: 'AKIATESTACCOUNT2', S3_ACCOUNT2_SECRET_ACCESS_KEY: 'secret-two-DO-NOT-LEAK',
}
