// Phase 5: the rules that turn a user's activity into a taste profile (pure functions, no I/O).
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildTasteProfile, explain, genreScores, mergeSignals, pickTop, rankCandidates, watchWeight, WEIGHTS } from '../src/services/taste.js'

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

describe('favourites and low ratings', () => {
  it('counts a favourite genre even with no activity', () => {
    assert.deepEqual(buildTasteProfile([], [horror]).topGenres.map((g) => g.name), ['Horror'])
  })

  it('lets a low rating override having watched and saved the same film, whatever the order', () => {
    const watched = { tmdbId: 1, title: 'A', weight: 3, reason: 'watched', enjoyed: true, genres: [action] }
    const low = { tmdbId: 1, title: 'A', weight: -3, reason: 'watched', veto: true, genres: [] }
    for (const entries of [[watched, low], [low, watched]]) {
      const [m] = mergeSignals(entries)
      assert.equal(m.weight, -3)
      assert.ok(!m.enjoyed)
    }
  })
})

const cand = (id, genreIds, extra = {}) => ({ raw: { id, genre_ids: genreIds, vote_average: 7, vote_count: 500, popularity: 10, ...extra.raw }, seeds: extra.seeds ?? [], themes: extra.themes ?? [] })
const seed = { tmdbId: 9, title: 'Seed', weight: 4, reason: 'liked', enjoyed: true }

describe('rankCandidates', () => {
  const scores = genreScores([sig(1, 4, [action]), sig(2, -3, [horror])])

  it('ranks liked genres and seed matches first and drops disliked genres', () => {
    const ranked = rankCandidates([cand(1, [18]), cand(2, [28]), cand(3, [27]), cand(4, [28], { seeds: [seed] })], { scores })
    assert.deepEqual(ranked.map((c) => c.raw.id), [4, 2, 1])
  })

  it('does not let a single perfect vote beat a well-rated film', () => {
    const ranked = rankCandidates([cand(1, [28], { raw: { vote_average: 10, vote_count: 1 } }), cand(2, [28], { raw: { vote_average: 8.5, vote_count: 5000 } })], { scores })
    assert.equal(ranked[0].raw.id, 2)
  })

  it('drops widely voted-on films with a poor average, but not ones too new to judge', () => {
    const ranked = rankCandidates([cand(1, [28], { raw: { vote_average: 3, vote_count: 500 } }), cand(2, [28], { raw: { vote_average: 0, vote_count: 2 } })], { scores })
    assert.deepEqual(ranked.map((c) => c.raw.id), [2])
  })

  it('stops one seed title filling the whole row', () => {
    const many = Array.from({ length: 12 }, (_, i) => cand(i + 1, [28], { seeds: [seed] }))
    assert.equal(pickTop(many, 20).length, 8)
  })

  it('explains each pick truthfully', () => {
    const context = { scores, favouriteIds: new Set() }
    assert.equal(explain(cand(1, [28], { seeds: [seed] }), context), 'Because you enjoyed Seed')
    assert.equal(explain(cand(1, [28], { seeds: [{ ...seed, enjoyed: false, reason: 'saved' }] }), context), 'Because you saved Seed')
    assert.equal(explain(cand(1, [28], { themes: [seed] }), context), 'Shares themes with Seed')
    assert.equal(explain(cand(1, [28]), context), 'Because you like Action')
    assert.equal(explain(cand(1, [28]), { scores, favouriteIds: new Set([28]) }), 'Based on your favourite genres: Action')
    assert.equal(explain(cand(1, [35]), context), 'Trending this week')
  })
})
