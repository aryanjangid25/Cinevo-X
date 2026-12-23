// Watch Party chat rules and storage.
import { PartyMessage } from '../models/index.js'

export const MAX_LENGTH = 500
export const HISTORY_LIMIT = 100
const KEEP_MS = 48 * 60 * 60 * 1000 // a room lasts at most 24 h at a time
export const REACTIONS = new Set(['love', 'funny', 'fire', 'wow', 'clap', 'popcorn', 'emotional', 'mindblown'])

// Messages are plain text (the client renders them as text, never as HTML). This strips control and
// text-direction override characters, keeps line breaks, and returns null for empty or oversized input.
export function cleanText(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_LENGTH * 2) return null
  const text = raw.normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B\u2028\u2029\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text && text.length <= MAX_LENGTH ? text : null
}

// Sliding-window limiter, e.g. createRateLimit([[5, 5000], [30, 60000]]). Keyed by user, so extra tabs share it.
export function createRateLimit(rules, now = Date.now) {
  const longest = Math.max(...rules.map(([, ms]) => ms))
  const hits = new Map()
  return (key) => {
    const time = now()
    const recent = (hits.get(key) ?? []).filter((t) => time - t < longest)
    const allowed = rules.every(([limit, ms]) => recent.filter((t) => time - t < ms).length < limit)
    if (allowed) recent.push(time)
    hits.set(key, recent)
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.length || time - v.at(-1) >= longest) hits.delete(k)
    return allowed
  }
}

export const shape = (m) => ({
  id: String(m._id), kind: m.kind, text: m.text, userId: m.user ? String(m.user) : null,
  name: m.name ?? null, avatar: m.avatar ?? null, at: m.createdAt,
})

export const history = async (roomId) =>
  (await PartyMessage.find({ room: roomId }).sort({ _id: -1 }).limit(HISTORY_LIMIT).lean()).reverse().map(shape)

// Returns { message, duplicate }. A repeated `key` from the same sender returns the message already stored.
export async function store({ room, kind, text, user, key }) {
  try {
    const doc = await PartyMessage.create({ room, kind, text, user: user?._id, name: user?.name, avatar: user?.avatar, key, purgeAt: Date.now() + KEEP_MS })
    return { message: shape(doc), duplicate: false }
  } catch (err) {
    if (err.code !== 11000 || !key) throw err
    const doc = await PartyMessage.findOne({ room, user: user?._id ?? null, key }).lean()
    return { message: shape(doc), duplicate: true }
  }
}
