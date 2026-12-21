// Phase 5: the rules that turn a user's activity into a taste profile (pure functions, no I/O).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildTasteProfile, mergeSignals, watchWeight, WEIGHTS } from '../src/services/taste.js'

const action = { id: 28, name: 'Action' }
const drama = { id: 18, name: 'Drama' }
const horror = { id: 27, name: 'Horror' }
const sig = (tmdbId, weight, genres, extra = {}) => ({ tmdbId, title: `Movie ${tmdbId}`, weight, reason: 'saved', genres, ...extra })

describe('watchWeight', () => {
  it('values finished films most and barely-started ones least', () => {
    assert.equal(watchWeight({ completed: true, positionSeconds: 7000, durationSeconds: 7200 }), WEIGHTS.watchedFinished)
    assert.equal(watchWeight({ completed: false, positionSeconds: 1000, durationSeconds: 7200 }), WEIGHTS.watchedMostly)
    assert.equal(watchWeight({ completed: false, positionSeconds: 100, durationSeconds: 7200 }), WEIGHTS.watchedBriefly)
    assert.equal(watchWeight({ completed: false }), WEIGHTS.watchedBriefly, 'missing numbers do not crash or divide by zero')
  })
})

describe('mergeSignals', () => {
  it('combines every action on the same movie into one signal', () => {
    const [m] = mergeSignals([
      { tmdbId: 1, title: 'A', weight: 2, reason: 'saved', genres: [] },
      { tmdbId: 1, title: 'A', weight: 3, reason: 'watched', genres: [action] },
      { tmdbId: 1, title: 'A', weight: 4, reason: 'liked', genres: [] },
    ])
    assert.equal(m.weight, 9)
    assert.equal(m.reason, 'watched', 'the strongest reason wins: watched > liked > saved')
    assert.deepEqual(m.genres, [action], 'genres are kept from whichever entry had them')
  })

  it('keeps different movies apart and preserves recency order', () => {
    const merged = mergeSignals([sig(2, 2, []), sig(1, 2, []), sig(2, 1, [])])
    assert.deepEqual(merged.map((m) => m.tmdbId), [2, 1])
  })

  it('does not mutate its input', () => {
    const input = [sig(1, 2, [action]), sig(1, 3, [])]
    const copy = structuredClone(input)
    mergeSignals(input)
    assert.deepEqual(input, copy)
  })
})

describe('buildTasteProfile', () => {
  it('ranks genres by the summed weight of the movies that have them', () => {
    const { topGenres } = buildTasteProfile([sig(1, 3, [action, drama]), sig(2, 2, [drama]), sig(3, 1, [horror])])
    assert.deepEqual(topGenres.map((g) => [g.name, g.score]), [['Drama', 5], ['Action', 3], ['Horror', 1]])
  })

  it('lets low ratings count against a genre, and drops genres that end up at or below zero', () => {
    const { topGenres } = buildTasteProfile([sig(1, 2, [horror]), sig(2, WEIGHTS.rated[1], [horror]), sig(3, 2, [action])])
    assert.deepEqual(topGenres.map((g) => g.name), ['Action'], 'Horror: 2 - 3 = -1')
  })

  it('returns at most three genres and breaks ties by name, so results are deterministic', () => {
    const many = [['Z', 1], ['A', 2], ['M', 3], ['B', 4]].map(([name, id]) => ({ id, name }))
    const { topGenres } = buildTasteProfile(many.map((g, i) => sig(i, 2, [g])))
    assert.deepEqual(topGenres.map((g) => g.name), ['A', 'B', 'M'])
  })

  it('picks the two strongest positive titles as seeds, never disliked or weak ones', () => {
    const { seeds } = buildTasteProfile([sig(1, 2, []), sig(2, 7, []), sig(3, -3, []), sig(4, 1, []), sig(5, 7, [])])
    assert.deepEqual(seeds.map((s) => s.tmdbId), [2, 5], 'weight 7 twice; recency order breaks the tie')
  })

  it('handles no activity and titles without genres', () => {
    assert.deepEqual(buildTasteProfile([]), { topGenres: [], seeds: [] })
    const profile = buildTasteProfile([sig(1, 3, [])])
    assert.deepEqual(profile.topGenres, [])
    assert.equal(profile.seeds.length, 1, 'a title can still seed "because you watched" without known genres')
  })
})
