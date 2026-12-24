import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { cosine, similarities } from '../src/services/contentSimilarity.js'
import { blend } from '../src/services/similar.js'

const movie = (id, { genres = [1], keywords = [], director = 9, cast = [], overview = '' } = {}) => ({
  id, overview, genres: genres.map((g) => ({ id: g })), keywords: { keywords: keywords.map((k) => ({ id: k })) },
  credits: { crew: [{ id: director, job: 'Director' }], cast: cast.map((c) => ({ id: c })) },
})

describe('content similarity', () => {
  it('computes cosine similarity', () => {
    const v = (o) => new Map(Object.entries(o))
    assert.ok(Math.abs(cosine(v({ a: 1, b: 1 }), v({ a: 1 })) - Math.SQRT1_2) < 1e-9)
    assert.equal(cosine(v({ a: 1 }), v({ b: 1 })), 0)
    assert.equal(cosine(v({}), v({ a: 1 })), 0)
  })
  it('scores a twin 1, a stranger 0 and a partial match in between', () => {
    const source = movie(1, { genres: [1, 2], keywords: [5, 6], cast: [7], overview: 'dream heist inside a sleeping mind' })
    const [twin, partial, stranger] = similarities(source, [
      { ...source, id: 2 },
      movie(3, { genres: [1], keywords: [5], director: 8, overview: 'a heist goes wrong' }),
      movie(4, { genres: [3], keywords: [99], director: 8, overview: 'farm animals' }),
    ])
    assert.ok(Math.abs(twin - 1) < 1e-9)
    assert.equal(stranger, 0)
    assert.ok(partial > 0.1 && partial < 0.9, String(partial))
  })
  it('leaves out fields the source has no data for', () => {
    const source = movie(1, { genres: [1] })
    const [same] = similarities(source, [movie(2, { genres: [1], keywords: [4], overview: 'anything' })])
    assert.ok(Math.abs(same - 1) < 1e-9)
  })
  it('lets similarity re-order the rule ranking, and keeps titles whose details fail', async () => {
    const source = movie(1, { genres: [1], keywords: [5] })
    const ranked = [2, 3, 4].map((id) => ({ raw: { id }, score: id === 4 ? 9 : 10 }))
    const tmdb = { get: async (path) => {
      if (path === '/movie/2') return movie(2, { genres: [7], director: 8 })
      if (path === '/movie/4') return movie(4, { genres: [1], keywords: [5] })
      throw new Error('down')
    } }
    const out = await blend(tmdb, source, ranked)
    assert.equal(out[0].raw.id, 4)
    assert.equal(out.length, 3)
    assert.equal(out.find((c) => c.raw.id === 3).match, 0)
    assert.deepEqual(await blend({ get: async () => { throw new Error('down') } }, source, ranked), ranked)
  })
})
