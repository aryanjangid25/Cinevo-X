import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { chooseSeeds, rankSurprise } from '../src/services/surprise.js'

const docs = (...ids) => ids.map((tmdbId) => ({ tmdbId, title: `Film ${tmdbId}` }))
const film = (id, genre = 1) => ({ id, genres: [{ id: genre }], overview: '' })

describe('surprise me', () => {
  const picked = (seeds) => seeds.map((s) => [s.tmdbId, s.source])

  it('uses five films, giving My List more places than watching', () => {
    const seeds = chooseSeeds(docs(1, 2, 3, 4, 5), docs(6, 7, 8, 9))
    assert.deepEqual(picked(seeds), [[6, 'saved'], [7, 'saved'], [8, 'saved'], [1, 'watched'], [2, 'watched']])
    assert.ok(seeds[0].weight > seeds[3].weight)
  })

  it('never uses a film rated 1 or 2 stars, and prefers liked ones over merely watched', () => {
    const rated = [{ tmdbId: 6, movieTitle: 'Film 6', rating: 1 }, { tmdbId: 1, movieTitle: 'Film 1', rating: 2 }, { tmdbId: 20, movieTitle: 'Film 20', rating: 5 }]
    assert.deepEqual(picked(chooseSeeds(docs(1, 2), docs(6, 7), rated)), [[7, 'saved'], [20, 'liked'], [2, 'watched']])
  })

  it('uses whatever there is when there are fewer than five, without repeats', () => {
    assert.deepEqual(chooseSeeds(docs(1), docs(1, 2)).map((s) => s.tmdbId), [1, 2])
    assert.equal(chooseSeeds([], docs(1, 2, 3, 4, 5, 6)).length, 5)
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
