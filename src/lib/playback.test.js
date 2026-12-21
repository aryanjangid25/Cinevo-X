import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { bufferedEnd, chooseSubtitle, decideOnError, keyboardCommand, linkExpired, linkLifetimeMs, loadPrefs, nextSpeed, savePrefs, seekTarget, shouldRenewLink, startPosition } from './playback.js'

const ranges = (...pairs) => ({ length: pairs.length, start: (i) => pairs[i][0], end: (i) => pairs[i][1] })

describe('seeking', () => {
  it('moves by a delta and never leaves the video', () => {
    assert.equal(seekTarget(100, 10, 7200), 110)
    assert.equal(seekTarget(3, -10, 7200), 0)
    assert.equal(seekTarget(7195, 10, 7200), 7200)
    assert.equal(seekTarget(NaN, 5, 100), 5)
    assert.equal(seekTarget(10, 5, NaN), 15) // duration not known yet: do not clamp the top
  })
  it('does not resume into the last seconds, or from nonsense', () => {
    assert.equal(startPosition(1200, 7200), 1200)
    assert.equal(startPosition(7195, 7200), 0)
    assert.equal(startPosition(0, 7200), 0)
    assert.equal(startPosition(-5, 7200), 0)
    assert.equal(startPosition(undefined, 7200), 0)
    assert.equal(startPosition(500, NaN), 500)
  })
  it('steps through playback speeds and stops at both ends', () => {
    assert.equal(nextSpeed(1, 1), 1.25)
    assert.equal(nextSpeed(1, -1), 0.75)
    assert.equal(nextSpeed(2, 1), 2)
    assert.equal(nextSpeed(0.5, -1), 0.5)
    assert.equal(nextSpeed(3, 1), 1.25) // unknown speed behaves like normal speed
  })
})

describe('buffering', () => {
  it('finds the end of the downloaded stretch that contains the current time', () => {
    assert.equal(bufferedEnd(ranges([0, 30], [100, 160]), 10), 30)
    assert.equal(bufferedEnd(ranges([0, 30], [100, 160]), 120), 160)
    assert.equal(bufferedEnd(ranges([0, 30], [100, 160]), 60), 60) // in a gap: nothing buffered ahead
    assert.equal(bufferedEnd(ranges(), 5), 5)
    assert.equal(bufferedEnd(null, 5), 5)
  })
})

describe('playback links', () => {
  it('knows when a link has expired or is about to', () => {
    const now = Date.parse('2026-01-01T12:00:00Z')
    assert.equal(linkExpired('2026-01-01T12:10:00Z', now), false)
    assert.equal(linkExpired('2026-01-01T11:59:59Z', now), true)
    assert.equal(linkExpired('2026-01-01T12:00:30Z', now, 60_000), true)
    assert.equal(linkExpired(undefined, now), true)
  })
  it('renews the link first, then gives up with an honest message', () => {
    assert.deepEqual(decideOnError({ code: 4, renewals: 0 }), { action: 'renew' })
    assert.deepEqual(decideOnError({ code: 2, renewals: 1 }), { action: 'renew' })
    const net = decideOnError({ code: 2, renewals: 2 })
    assert.equal(net.action, 'fail')
    assert.equal(net.kind, 'network')
    assert.equal(decideOnError({ code: 4, renewals: 2 }).kind, 'unsupported')
    assert.equal(decideOnError({ code: 3, renewals: 0 }).kind, 'decode') // a new link cannot fix a decoding problem
    assert.equal(decideOnError({ code: 1 }).action, 'ignore')
  })
})

describe('renewing links before they are needed', () => {
  const base = { expiresAtLocal: 100_000, now: 100_000, current: 30, bufferedEnd: 30, duration: 2400 }
  it('renews when the link has expired and little video is downloaded ahead', () => {
    assert.equal(shouldRenewLink(base), true)
    assert.equal(shouldRenewLink({ ...base, now: 91_000 }), true) // inside the 10 s safety margin
    assert.equal(shouldRenewLink({ ...base, now: 200_000 }), true)
  })
  it('does nothing while the link is valid', () => {
    assert.equal(shouldRenewLink({ ...base, now: 50_000 }), false)
    assert.equal(shouldRenewLink({ ...base, expiresAtLocal: 0 }), false)
  })
  it('does nothing when plenty of video is already downloaded, or all of it', () => {
    assert.equal(shouldRenewLink({ ...base, bufferedEnd: 80 }), false) // 50 s ahead
    assert.equal(shouldRenewLink({ ...base, bufferedEnd: 2399.5, current: 2390 }), false)
    assert.equal(shouldRenewLink({ ...base, bufferedEnd: 2399.5, current: 2390, duration: NaN }), true) // length unknown
  })
  it('measures link lifetime from the server pair, ignoring this device\'s clock', () => {
    assert.equal(linkLifetimeMs({ issuedAt: '2026-01-01T10:00:00Z', expiresAt: '2026-01-01T12:00:00Z' }, 0), 7_200_000)
    assert.equal(linkLifetimeMs({ expiresAt: '2026-01-01T12:00:00Z' }, Date.parse('2026-01-01T11:59:00Z')), 60_000) // old server: falls back
    assert.equal(linkLifetimeMs({ issuedAt: 'x', expiresAt: 'y' }, 0), 0)
  })
})

describe('keyboard shortcuts', () => {
  const k = (key, extra = {}) => keyboardCommand({ key, ...extra })
  it('maps the familiar keys', () => {
    assert.deepEqual(k(' '), { type: 'toggle' })
    assert.deepEqual(k('k'), { type: 'toggle' })
    assert.deepEqual(k('ArrowLeft'), { type: 'seek', value: -5 })
    assert.deepEqual(k('ArrowRight'), { type: 'seek', value: 5 })
    assert.deepEqual(k('j'), { type: 'seek', value: -10 })
    assert.deepEqual(k('L'), { type: 'seek', value: 10 })
    assert.deepEqual(k('ArrowUp'), { type: 'volume', value: 0.05 })
    assert.deepEqual(k('m'), { type: 'mute' })
    assert.deepEqual(k('f'), { type: 'fullscreen' })
    assert.deepEqual(k('c'), { type: 'captions' })
    assert.deepEqual(k('>'), { type: 'speed', value: 1 })
    assert.deepEqual(k('5'), { type: 'jump', value: 0.5 })
    assert.deepEqual(k('End'), { type: 'jump', value: 1 })
    assert.equal(k('x'), null)
  })
  it('leaves browser shortcuts and focused buttons alone', () => {
    assert.equal(k('f', { ctrlKey: true }), null)
    assert.equal(k('ArrowLeft', { altKey: true }), null) // browser back
    assert.equal(k('r', { metaKey: true }), null)
    assert.equal(k(' ', { targetTag: 'BUTTON' }), null)
    assert.deepEqual(k('k', { targetTag: 'BUTTON' }), { type: 'toggle' })
    assert.equal(k('ArrowLeft', { targetTag: 'INPUT' }), null) // the volume slider handles its own arrows
    assert.equal(k('m', { targetTag: 'INPUT' }), null)
  })
})

describe('subtitles and preferences', () => {
  const tracks = [{ id: 'a', language: 'en' }, { id: 'b', language: 'es' }]
  it('re-selects the language used last time, when this video has it', () => {
    assert.equal(chooseSubtitle(tracks, 'es'), 'b')
    assert.equal(chooseSubtitle(tracks, 'fr'), null)
    assert.equal(chooseSubtitle(tracks, null), null)
  })
  const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }
  it('keeps volume, mute and subtitle choice, and survives bad data or blocked storage', () => {
    const s = memory()
    assert.deepEqual(loadPrefs(s), { volume: 1, muted: false, subtitle: null })
    savePrefs({ volume: 0.4, muted: true, subtitle: 'es' }, s)
    assert.deepEqual(loadPrefs(s), { volume: 0.4, muted: true, subtitle: 'es' })
    s.setItem('cineverse.player', '{"volume": 9, "muted": "yes"}')
    assert.deepEqual(loadPrefs(s), { volume: 1, muted: false, subtitle: null })
    s.setItem('cineverse.player', 'not json')
    assert.equal(loadPrefs(s).volume, 1)
    const blocked = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    assert.equal(loadPrefs(blocked).volume, 1)
    assert.doesNotThrow(() => savePrefs({ volume: 1, muted: false }, blocked))
  })
})
