import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { KEEP_MESSAGES, formatPartyDuration, mergeMessages } from './partyChat.js'

const m = (n) => ({ id: String(n).padStart(6, '0') })

describe('watch party chat helpers', () => {
  it('merges history and live messages in order without duplicates', () => {
    assert.deepEqual(mergeMessages([m(2), m(3)], [m(1), m(2)]), [m(1), m(2), m(3)])
  })
  it('keeps only the newest messages', () => {
    const all = Array.from({ length: KEEP_MESSAGES + 5 }, (_, i) => m(i))
    assert.equal(mergeMessages([], all)[0].id, m(5).id)
  })
  it('reports a duration only when both times are known', () => {
    assert.equal(formatPartyDuration('2026-01-01T10:00:00Z', '2026-01-01T11:05:00Z'), '1 h 5 min')
    assert.equal(formatPartyDuration(null, '2026-01-01T11:05:00Z'), null)
    assert.equal(formatPartyDuration('2026-01-01T10:00:00Z', null), null)
  })
})
