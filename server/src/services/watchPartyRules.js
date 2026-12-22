// Pure Watch Party rules (no database), so they can be tested on their own.
import { randomInt } from 'node:crypto'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0/O, 1/I/L
export const CODE_LENGTH = 8
export const IDLE_MS = 2 * 60 * 60 * 1000 // nobody has had the room open for this long
export const PURGE_AFTER_MS = 24 * 60 * 60 * 1000 // finished rooms are kept this long, to explain old links

export const generateCode = () => Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
export const normalizeCode = (raw) => String(raw ?? '').toUpperCase().replace(/[\s-]/g, '')
export const isCode = (code) => code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c))

export const isExpired = (room, now = Date.now()) => room.expiresAt <= now || now - room.lastActivityAt > IDLE_MS
const everyoneReady = (room) => room.participants.length > 1 && room.participants.every((p) => String(p.user?._id ?? p.user) === String(room.host) || p.ready)

// waiting | ready | active | ended | expired
export function statusOf(room, now = Date.now()) {
  if (room.status === 'ended') return 'ended'
  if (isExpired(room, now)) return 'expired'
  return room.status === 'waiting' && everyoneReady(room) ? 'ready' : room.status
}

// Why a NEW participant cannot join: [httpStatus, message], or null.
export function joinRefusal(room, userId, now = Date.now()) {
  const status = statusOf(room, now)
  if (status === 'ended') return [410, 'This Watch Party has already ended.']
  if (status === 'expired') return [410, 'This room has expired.']
  if (room.removed.some((id) => String(id) === String(userId))) return [403, 'The host removed you from this room.']
  if (room.isLocked) return [423, 'The host has locked this room.']
  if (room.participants.length >= room.participantLimit) return [409, 'This room is full.']
  return null
}

export function startBlocker(room, movieAvailable) {
  if (room.status !== 'waiting') return 'The party has already started.'
  if (!movieAvailable) return 'This movie is no longer available to watch.'
  if (room.participants.length < 2) return 'Invite at least one friend first.'
  return everyoneReady(room) ? null : 'Waiting for everyone to be ready.'
}
