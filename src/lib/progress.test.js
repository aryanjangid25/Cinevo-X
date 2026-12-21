// Run with `npm run test:client`.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createProgressSaver, progressFraction, progressPayload, resumePosition } from './progress.js'
import { formatClock, timeAgo } from './format.js'
import { historyToMovie, savedToMovie } from './movies.js'

describe('resumePosition', () => {
  it('resumes a few seconds before where the viewer stopped', () => {
    assert.equal(resumePosition({ positionSeconds: 600, durationSeconds: 7200 }), 597)
  })
  it('starts over when there is nothing to resume', () => {
    assert.equal(resumePosition(null), 0)
    assert.equal(resumePosition({ positionSeconds: 6000, durationSeconds: 6100, completed: true }), 0)
    assert.equal(resumePosition({ positionSeconds: 6900, durationSeconds: 7200 }), 0, 'past 95%')
    assert.equal(resumePosition({ positionSeconds: 6, durationSeconds: 7200 }), 0, 'barely started')
  })
})

describe('progressPayload', () => {
  it('describes a normal playing video, rounded to a tenth of a second', () => {
    assert.deepEqual(progressPayload({ currentTime: 123.456, duration: 7200.04 }), { positionSeconds: 123.5, durationSeconds: 7200 })
  })
  it('never reports a position beyond the duration', () => {
    assert.deepEqual(progressPayload({ currentTime: 7300, duration: 7200 }), { positionSeconds: 7200, durationSeconds: 7200 })
    const p = progressPayload({ currentTime: 100.04, duration: 100.04 })
    assert.ok(p.positionSeconds <= p.durationSeconds)
  })
  it('saves nothing when there is nothing meaningful to save', () => {
    assert.equal(progressPayload({ currentTime: 2, duration: 7200 }), null, 'first seconds')
    assert.equal(progressPayload({ currentTime: 100, duration: NaN }), null, 'metadata not loaded')
    assert.equal(progressPayload({ currentTime: 100, duration: Infinity }), null, 'live stream')
    assert.equal(progressPayload({ currentTime: 100, duration: 0 }), null)
    assert.equal(progressPayload({ currentTime: 100, duration: 90_000 }), null, 'longer than the server accepts')
    assert.equal(progressPayload({ currentTime: NaN, duration: 100 }), null)
  })
})

describe('progressFraction', () => {
  it('is clamped to 0..1 and safe with missing data', () => {
    assert.equal(progressFraction({ positionSeconds: 50, durationSeconds: 200 }), 0.25)
    assert.equal(progressFraction({ positionSeconds: 500, durationSeconds: 200 }), 1)
    assert.equal(progressFraction({}), 0)
  })
})

describe('createProgressSaver', () => {
  const setup = (intervalMs = 15_000) => {
    let clock = 1_000_000
    const sent = []
    const saver = createProgressSaver({ save: (p, o) => { sent.push({ ...p, keepalive: Boolean(o?.keepalive) }) }, now: () => clock, intervalMs })
    return { saver, sent, advance: (ms) => { clock += ms } }
  }
  const at = (currentTime) => ({ currentTime, duration: 7200 })

  it('saves the first real position straight away, then at most once per interval', async () => {
    const { saver, sent, advance } = setup()
    await saver.tick(at(10))
    advance(1000); await saver.tick(at(11))
    advance(5000); await saver.tick(at(16))
    assert.equal(sent.length, 1, 'ticks inside the interval are skipped')
    advance(15_000); await saver.tick(at(31))
    assert.deepEqual(sent.map((s) => s.positionSeconds), [10, 31])
  })

  it('does not re-send an unchanged position (e.g. paused)', async () => {
    const { saver, sent, advance } = setup()
    await saver.tick(at(100))
    advance(60_000); await saver.tick(at(100))
    await saver.flush(at(100.4))
    assert.equal(sent.length, 1)
  })

  it('flushes immediately on pause or leaving, ignoring the interval, and can mark the request keepalive', async () => {
    const { saver, sent, advance } = setup()
    await saver.tick(at(50))
    advance(500)
    await saver.flush(at(80), { keepalive: true })
    assert.deepEqual(sent.map((s) => [s.positionSeconds, s.keepalive]), [[50, false], [80, true]])
  })

  it('skips the opening seconds and unknown durations', async () => {
    const { saver, sent } = setup()
    await saver.tick(at(1)); await saver.flush({ currentTime: 40, duration: NaN })
    assert.equal(sent.length, 0)
  })

  it('swallows save failures so playback is never disturbed', async () => {
    const saver = createProgressSaver({ save: async () => { throw new Error('offline') }, now: () => 0 })
    await assert.doesNotReject(saver.flush(at(60)))
  })

  it('records the end of the movie as finished (position = duration)', async () => {
    const { saver, sent } = setup()
    await saver.flush({ currentTime: 7200, duration: 7200 })
    assert.deepEqual(sent[0], { positionSeconds: 7200, durationSeconds: 7200, keepalive: false })
  })
})

describe('formatting', () => {
  it('formats clock times', () => {
    assert.equal(formatClock(605), '10:05')
    assert.equal(formatClock(3725), '1:02:05')
    assert.equal(formatClock(-5), '0:00')
    assert.equal(formatClock(undefined), '0:00')
  })
  it('describes how long ago something happened', () => {
    const now = Date.parse('2026-12-18T12:00:00Z')
    const ago = (ms) => timeAgo(new Date(now - ms).toISOString(), now)
    assert.equal(ago(10_000), 'just now')
    assert.match(ago(5 * 60_000), /5 minutes ago/)
    assert.match(ago(3 * 3_600_000), /3 hours ago/)
    assert.match(ago(86_400_000), /yesterday/)
    assert.match(ago(3 * 86_400_000), /3 days ago/)
    assert.equal(ago(90 * 86_400_000), new Date(now - 90 * 86_400_000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }))
    assert.equal(timeAgo('not a date'), '')
  })
})

describe('saved entries -> movie shape', () => {
  const entry = { tmdbId: 7, title: 'Seven', posterPath: '/p.jpg', releaseDate: '2020-05-06', releaseYear: 2020, rating: 7.1, voteCount: 12, genres: [{ tmdbId: 18, name: 'Drama' }] }
  it('maps storage fields to what the movie components use', () => {
    assert.deepEqual(savedToMovie(entry), {
      id: 7, title: 'Seven', overview: '', posterPath: '/p.jpg', backdropPath: null, releaseDate: '2020-05-06', year: 2020, rating: 7.1, voteCount: 12, genres: [{ id: 18, name: 'Drama' }],
    })
  })
  it('copes with older entries that lack the newer fields', () => {
    const old = savedToMovie({ tmdbId: 1, title: 'Old' })
    assert.equal(old.releaseDate, null)
    assert.deepEqual(old.genres, [])
  })
  it('adds progress and a caption for history entries', () => {
    const m = historyToMovie({ ...entry, positionSeconds: 1800, durationSeconds: 7200, completed: false, lastWatchedAt: new Date().toISOString() })
    assert.equal(m.progress, 0.25)
    assert.match(m.caption, /^Watched /)
    const done = historyToMovie({ ...entry, positionSeconds: 7200, durationSeconds: 7200, completed: true, lastWatchedAt: new Date().toISOString() })
    assert.equal(done.progress, 1)
    assert.match(done.caption, /^Finished /)
  })
})
