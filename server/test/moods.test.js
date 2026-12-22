import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/app.js'
import { loadConfig } from '../src/config.js'
import { MOODS } from '../src/tmdb/moods.js'
import { MOODS as CLIENT_MOODS } from '../../src/lib/moods.js'
import { startMockTmdb } from './mockTmdb.js'

let mock, server, base
before(async () => {
  mock = await startMockTmdb()
  const config = loadConfig({ TMDB_BASE_URL: mock.url, TMDB_READ_ACCESS_TOKEN: 'test-token', CLIENT_ORIGIN: 'http://app.test' })
  server = await new Promise((r) => { const s = createApp(config).listen(0, () => r(s)) })
  base = `http://127.0.0.1:${server.address().port}/api/movies/mood`
})
after(async () => { server.close(); await mock.close() })

describe('mood discovery', () => {
  it('offers the same moods in the client and server', () => {
    assert.deepEqual(CLIENT_MOODS.map((m) => m.id), Object.keys(MOODS))
  })
  for (const mood of Object.keys(MOODS)) {
    it(`${mood}: queries discover with its filters`, async () => {
      mock.requests.length = 0
      const res = await fetch(`${base}/${mood}?page=2`)
      assert.equal(res.status, 200)
      assert.ok(Array.isArray((await res.json()).results))
      const { query } = mock.requests.find((r) => r.path === '/discover/movie')
      assert.equal(query.page, '2')
      assert.equal(query.include_adult, 'false')
      if (mood === 'mind-bending') assert.equal(query.with_keywords, '500')
      else assert.equal(query.with_genres, MOODS[mood].with_genres)
    })
  }
  it('rejects unknown moods and bad pages', async () => {
    for (const path of ['/sleepy', '/constructor', '/comedy?page=0', '/comedy?page=abc']) {
      assert.equal((await fetch(base + path)).status, 400, path)
    }
  })
})
