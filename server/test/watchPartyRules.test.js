import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as r from '../src/services/watchPartyRules.js'

const NOW = Date.now()
const room = (extra = {}) => ({
  host: 'h', status: 'waiting', isLocked: false, participantLimit: 3, removed: [], participants: [{ user: 'h', ready: false }],
  expiresAt: NOW + 3_600_000, lastActivityAt: NOW, ...extra,
})
const two = (ready) => room({ participants: [{ user: 'h' }, { user: 'a', ready }] })
const refused = (extra) => r.joinRefusal(room(extra), 'x', NOW)?.[0]

describe('watch party rules', () => {
  it('generates valid, non-repeating codes', () => {
    const codes = Array.from({ length: 5000 }, r.generateCode)
    assert.ok(codes.every(r.isCode))
    assert.equal(new Set(codes).size, codes.length)
    assert.equal(r.normalizeCode(' abcd-efgh '), 'ABCDEFGH')
    assert.equal(r.isCode('ABC'), false)
    assert.equal(r.isCode('ABCDEFG0'), false)
  })
  it('refuses joins for the right reasons', () => {
    assert.equal(refused({}), undefined)
    assert.equal(refused({ status: 'ended' }), 410)
    assert.equal(refused({ expiresAt: NOW - 1 }), 410)
    assert.equal(refused({ lastActivityAt: NOW - r.IDLE_MS - 1 }), 410)
    assert.equal(refused({ isLocked: true }), 423)
    assert.equal(refused({ participantLimit: 1 }), 409)
    assert.equal(refused({ removed: ['x'] }), 403)
  })
  it('gates the start on people, readiness and the movie', () => {
    assert.match(r.startBlocker(room(), true), /Invite/)
    assert.match(r.startBlocker(two(false), true), /ready/)
    assert.equal(r.startBlocker(two(true), true), null)
    assert.equal(r.statusOf(two(true), NOW), 'ready')
    assert.match(r.startBlocker(two(true), false), /available/)
  })
})
