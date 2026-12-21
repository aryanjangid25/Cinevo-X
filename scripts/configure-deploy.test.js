import test from 'node:test'
import assert from 'node:assert/strict'
import { configureCors, configureVercel, toOrigin } from './configure-deploy.mjs'

const base = { rewrites: [{ source: '/(.*)', destination: '/index.html' }], headers: [] }

test('API rewrite goes before the SPA fallback and can be re-run', () => {
  const once = configureVercel(base, 'https://a.onrender.com')
  const twice = configureVercel(once, 'https://b.onrender.com')
  assert.deepEqual(twice.rewrites, [
    { source: '/api/:path*', destination: 'https://b.onrender.com/api/:path*' },
    { source: '/(.*)', destination: '/index.html' },
  ])
})

test('CORS keeps localhost and adds the site', () => {
  const out = configureCors({ CORSRules: [{ AllowedOrigins: [], AllowedMethods: ['PUT'] }] }, 'https://x.vercel.app')
  assert.deepEqual(out.CORSRules[0], { AllowedOrigins: ['http://localhost:5173', 'https://x.vercel.app'], AllowedMethods: ['PUT'] })
})

test('only bare https origins are accepted', () => {
  assert.equal(toOrigin('https://x.vercel.app/'), 'https://x.vercel.app')
  for (const bad of ['http://x.com', 'https://x.com/api', 'https://u:p@x.com', 'nonsense']) assert.throws(() => toOrigin(bad))
})
