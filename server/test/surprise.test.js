import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chooseSeeds, rankSurprise } from '../src/services/surprise.js'

const docs = (...ids) => ids.map((tmdbId) => ({ tmdbId, title: `Film ${tmdbId}` }))
const film = (id, genre = 1) => ({ id, genres: [{ id: genre }], overview: '' })

describe('surprise me', () => {
  it('uses five films, mixing watched and saved', () => {
    const seeds = chooseSeeds(docs(1, 2, 3, 4, 5), docs(6, 7, 8))
    assert.deepEqual(seeds.map((s) => [s.tmdbId, s.source]), [[1, 'watched'], [6, 'saved'], [2, 'watched'], [7, 'saved'], [3, 'watched']])
  })

  it('uses whatever there is when there are fewer than five, without repeats', () => {
    assert.deepEqual(chooseSeeds(docs(1), docs(1, 2)).map((s) => s.tmdbId), [1, 2])
    assert.deepEqual(chooseSeeds([], []), [])
  })

  it('puts films recommended by several seeds first and leaves out seen ones', async () => {
    const recommendations = { 1: [10, 11, 99], 2: [12, 11] }
    const tmdb = {
      get: async (path) => {
        const [, id, more] = path.match(/^\/movie\/(\d+)(\/recommendations)?$/)
        return more ? { results: recommendations[id].map((r) => ({ id: r })) } : film(Number(id))
      },
    }
    const seeds = chooseSeeds(docs(1), docs(2))
    const ranked = await rankSurprise({ tmdb, seeds, seen: new Set([99]) })
    assert.equal(ranked[0].raw.id, 11)
    assert.deepEqual(ranked.map((c) => c.raw.id).sort(), [10, 11, 12])
    assert.ok(ranked.every((c) => c.match === 100))
  })
})
