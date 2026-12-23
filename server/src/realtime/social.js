// Watch Party chat, reactions, presence and notifications, on the same Socket.IO server as playback.
// Each room has a "social:<roomId>" channel, separate from the playback channel, so it works before the party starts.
// Presence and rate limits live in this process (like playback broadcasts: one instance only).
import { randomUUID } from 'node:crypto'
import { isValidObjectId } from 'mongoose'
import { WatchParty } from '../models/index.js'
import * as chat from '../services/partyChat.js'
import { statusOf } from '../services/watchPartyRules.js'

export const RECONNECT_GRACE_MS = 15_000
const channel = (roomId) => `social:${roomId}`
let io = null
const presence = new Map() // roomId -> Map(userId -> { sockets:Set, timer })

const chatLimit = chat.createRateLimit([[5, 5000], [30, 60_000]])
const reactionLimit = chat.createRateLimit([[8, 10_000], [30, 60_000]])
const joinLimit = chat.createRateLimit([[15, 10_000]])

const statusFor = (entry) => (entry.sockets.size ? 'connected' : entry.timer ? 'reconnecting' : 'disconnected')
export const isConnected = (roomId, userId) => Boolean(presence.get(roomId)?.get(userId)?.sockets.size)
const snapshot = (roomId) => Object.fromEntries([...(presence.get(roomId) ?? [])].map(([userId, e]) => [userId, statusFor(e)]))
const publishPresence = (roomId) => io?.to(channel(roomId)).emit('participant:presence', { roomId, presence: snapshot(roomId) })

function connected(roomId, userId, socketId) {
  const room = presence.get(roomId) ?? presence.set(roomId, new Map()).get(roomId)
  const entry = room.get(userId) ?? room.set(userId, { sockets: new Set(), timer: null }).get(userId)
  clearTimeout(entry.timer)
  entry.timer = null
  entry.sockets.add(socketId)
  publishPresence(roomId)
}

function disconnected(roomId, userId, socketId) {
  const entry = presence.get(roomId)?.get(userId)
  if (!entry?.sockets.delete(socketId) || entry.sockets.size) return
  entry.timer = setTimeout(() => {
    entry.timer = null
    publishPresence(roomId)
    // Nobody left: forget the room, so memory does not grow with every room ever opened.
    if ([...(presence.get(roomId)?.values() ?? [])].every((e) => !e.sockets.size && !e.timer)) presence.delete(roomId)
  }, RECONNECT_GRACE_MS)
  entry.timer.unref()
  publishPresence(roomId)
}

function forgetRoom(roomId) {
  for (const e of presence.get(roomId)?.values() ?? []) clearTimeout(e.timer)
  presence.delete(roomId)
}

// Sends only to sockets whose user is still in the room, and drops the rest from the channel.
async function toMembers(room, event, payload) {
  if (!io) return
  const members = new Set(room.participants.map((p) => String(p.user?._id ?? p.user)))
  for (const s of await io.in(channel(room.id)).fetchSockets()) {
    if (members.has(s.data.userId)) s.emit(event, payload)
    else s.leave(channel(room.id))
  }
}

// ---- called by the REST controller after it has changed a room (a failure here never fails that request) -----------
const quietly = async (work) => { try { await work() } catch (err) { console.error(`Watch Party notify failed: ${err.message}`) } }

export const notify = (room, text, key) => quietly(async () => {
  const { message, duplicate } = await chat.store({ room: room._id, kind: 'system', text, key })
  if (!duplicate) await toMembers(room, 'chat:message', { roomId: room.id, message })
})

// Tells members to reload the room. `event` says why.
export const changed = (room, event = 'participant:updated') => quietly(async () => {
  await toMembers(room, event, { roomId: room.id })
  if (room.status === 'ended') forgetRoom(room.id)
})

// Removes someone who left or was removed from every channel of the room.
export const drop = (roomId, userId, reason) => quietly(async () => {
  const entry = presence.get(roomId)?.get(String(userId))
  clearTimeout(entry?.timer)
  presence.get(roomId)?.delete(String(userId))
  if (!io) return
  for (const s of await io.fetchSockets()) {
    if (s.data.userId !== String(userId) || !(s.rooms.has(channel(roomId)) || s.rooms.has(roomId))) continue
    s.leave(channel(roomId))
    s.leave(roomId) // playback channel
    s.emit('party:removed', { roomId, reason })
  }
  publishPresence(roomId)
})

// Signing out ends this account's live connections; a still signed-in device simply reconnects.
export const signOutSockets = (userId) => quietly(async () => {
  for (const s of (await io?.fetchSockets()) ?? []) if (s.data.userId === String(userId)) s.disconnect(true)
})

// ---- socket events ----------------------------------------------------------------------------------------------------
export function attachSocial(server, socket, signedInUser) {
  io = server
  const joined = new Set()

  // Every event: authenticated user, real membership and an open room are checked on the server.
  const on = (event, limit, handler) => socket.on(event, async (payload, ack) => {
    if (typeof ack !== 'function') return
    try {
      const user = await signedInUser(socket)
      if (!user) return ack({ error: 'Please sign in again.', code: 'unauthorized' })
      if (!limit(String(user._id))) return ack({ error: 'You are going too fast. Wait a moment.', limited: true })
      const roomId = payload?.roomId
      const room = typeof roomId === 'string' && isValidObjectId(roomId) && await WatchParty.findOne({ _id: roomId, 'participants.user': user._id })
      if (!room || ['ended', 'expired'].includes(statusOf(room))) {
        if (typeof roomId === 'string') socket.leave(channel(roomId))
        return ack({ error: 'Room not available.' })
      }
      ack(await handler({ room, user, payload }))
    } catch (err) {
      console.error(`Watch Party ${event} failed: ${err.message}`)
      ack({ error: 'Something went wrong.' })
    }
  })

  on('party:join', joinLimit, async ({ room, user }) => {
    socket.data.userId = String(user._id)
    await socket.join(channel(room.id))
    // The tab may have closed while we were looking things up; its disconnect handler has already run.
    if (!socket.connected) return { error: 'Disconnected.' }
    joined.add(room.id)
    connected(room.id, socket.data.userId, socket.id)
    return { messages: await chat.history(room._id), presence: snapshot(room.id) }
  })

  on('chat:send', chatLimit, async ({ room, user, payload }) => {
    const text = chat.cleanText(payload.text)
    if (!text) return { error: `Write 1 to ${chat.MAX_LENGTH} characters.` }
    const { clientId, announcement = false } = payload
    if (typeof clientId !== 'string' || !/^[\w-]{8,64}$/.test(clientId) || typeof announcement !== 'boolean') return { error: 'Invalid message.' }
    if (announcement && String(room.host) !== String(user._id)) return { error: 'Only the host can make announcements.' }
    const { message, duplicate } = await chat.store({ room: room._id, kind: announcement ? 'announcement' : 'chat', text, user, key: clientId })
    if (!duplicate) await toMembers(room, 'chat:message', { roomId: room.id, message })
    return { message }
  })

  on('reaction:send', reactionLimit, async ({ room, user, payload: { reaction } }) => {
    if (!chat.REACTIONS.has(reaction)) return { error: 'Unknown reaction.' }
    await toMembers(room, 'reaction:received', { roomId: room.id, id: randomUUID(), reaction, userId: String(user._id), name: user.name, avatar: user.avatar })
    return { ok: true }
  })

  socket.on('disconnect', () => joined.forEach((roomId) => disconnected(roomId, socket.data.userId, socket.id)))
}
