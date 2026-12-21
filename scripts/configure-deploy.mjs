// Points the deployment files at your real hosts.
//   node scripts/configure-deploy.mjs https://your-api.onrender.com https://your-site.vercel.app
// - vercel.json: proxies /api/* to the API (keeps the login cookie first-party)
// - docs/aws/bucket-cors.json: lets the site upload to S3
// Safe to run again with different addresses.
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function toOrigin(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`Expected an https:// address with no path, got: ${value}`)
  }
  return url.origin
}

export function configureVercel(config, apiOrigin) {
  const rewrites = config.rewrites.filter((r) => r.source !== '/api/:path*')
  // Order matters: the API rule must come before the single-page-app fallback.
  return { ...config, rewrites: [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }, ...rewrites] }
}

export function configureCors(cors, siteOrigin) {
  return { CORSRules: cors.CORSRules.map((rule) => ({ ...rule, AllowedOrigins: ['http://localhost:5173', siteOrigin] })) }
}

function update(file, change) {
  const url = new URL(`../${file}`, import.meta.url)
  writeFileSync(url, `${JSON.stringify(change(JSON.parse(readFileSync(url, 'utf8'))), null, 2)}\n`)
  console.log(`updated ${file}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [api, site] = process.argv.slice(2)
    if (!api || !site) throw new Error('Usage: node scripts/configure-deploy.mjs <api-url> <site-url>')
    const apiOrigin = toOrigin(api)
    const siteOrigin = toOrigin(site)
    update('vercel.json', (c) => configureVercel(c, apiOrigin))
    update('docs/aws/bucket-cors.json', (c) => configureCors(c, siteOrigin))
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
