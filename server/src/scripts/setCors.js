// Lets the browser upload straight to each ready bucket: npm --prefix server run s3:cors
// Origins come from CLIENT_ORIGIN. This replaces the bucket's existing S3 CORS rules.
import { PutBucketCorsCommand } from '@aws-sdk/client-s3'
import { loadConfig } from '../config.js'
import { defaultClientFactory } from '../storage/index.js'

const config = loadConfig()
const origins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean)
const ready = config.storage.accounts.filter((a) => a.status === 'ready')
if (!ready.length) { console.log('No storage account is ready. Check server/.env.'); process.exit(1) }

for (const account of ready) {
  try {
    await defaultClientFactory(account).send(new PutBucketCorsCommand({
      Bucket: account.bucket,
      CORSConfiguration: { CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ['PUT', 'GET', 'HEAD'], AllowedHeaders: ['*'], MaxAgeSeconds: 3000 }] },
    }))
    console.log(`✓ CORS set on ${account.bucket} for ${origins.join(', ')}`)
  } catch (err) {
    console.log(`✗ ${account.bucket}: ${err.name}: ${err.message}`)
    process.exitCode = 1
  }
}
