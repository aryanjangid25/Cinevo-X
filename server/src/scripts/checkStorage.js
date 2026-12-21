// Verifies each configured S3 account: npm --prefix server run s3:check
import { loadConfig } from '../config.js'
import { createStorage } from '../storage/index.js'

const config = loadConfig()
const storage = createStorage(config.storage)
let failed = false

for (const a of config.storage.accounts) {
  if (a.status === 'not_configured') { console.log(`- ${a.id}: not configured (skipped)`); continue }
  if (a.status !== 'ready') { console.log(`✗ ${a.id}: ${a.status}${a.problems.length ? ` - ${a.problems.join('; ')}` : ''}`); failed ||= a.status === 'misconfigured'; continue }
  const result = await storage.probe(a.id)
  console.log(`${result.ok ? '✓' : '✗'} ${a.id} (${a.bucket}, ${a.region})`)
  for (const [name, c] of Object.entries(result.checks)) console.log(`    ${c.ok ? 'ok  ' : 'FAIL'} ${name}${c.state ? ` (${c.state})` : ''}${c.error ? ` - ${c.error}` : ''}`)
  failed ||= !result.ok
}
if (!storage.isConfigured()) { console.log('No storage account is ready. See docs/AWS_SETUP.md.'); failed = true }
process.exit(failed ? 1 : 0)
