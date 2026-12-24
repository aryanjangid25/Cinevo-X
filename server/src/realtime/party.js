// Watch Party playback sync. MongoDB holds the authoritative state, so it survives restarts.
// Broadcasts reach this process only: add the Socket.IO Redis adapter before running more than one instance.
import { Server } from 'socket.io'
import cookieParser from 'cookie-parser'
import { isValidObjectId } from 'mongoose'
import { authenticate } from '../middleware/auth.js'
import { WatchParty } from '../models/index.js'
import { pickPlayableAsset } from '../services/playback.js'
import { statusOf } from '../services/watchPartyRules.js'
import { attachSocial } from './social.js'
import { createRateLimit } from '../services/partyChat.js'
import { keepAlive } from '../services/watchPartyHost.js'

export const MAX_SOCKETS_PER_USER = 8
const SESSION_CHECK_MS = 60_000
const DURATION_CACHE_MS = 30_000

export const positionAt = ({ position = 0, playing, at } = {}, duration, now = Date.now()) =>
  Math.min(position + (playing && at ? (now - at) / 1000 : 0), duration || Infinity)

const view = (room, duration) => {
  const p = room.playback ?? {}
  const position = positionAt(p, duration)
  const ended = Boolean(duration) && position >= duration - 0.5
  return { position, playing: Boolean(p.playing) && !ended, ended, duration, version: p.version ?? 0 }
}

export function attachPartySocket(httpServer, config) {
  // Under /api so the existing Vercel rewrite and Vite proxy carry it, with the same cookie.
  const io = new Server(httpServer, {
    // Vercel's rewrite drops the trailing slash from /api/socket.io/, so answer with and without it.
    addTrailingSlash: false,
    path: '/api/socket.io', maxHttpBufferSize: 4000, // room for a 500-character chat message in any script
    allowRequest: (req, done) => done(null, !req.headers.origin || config.clientOrigins.includes(req.headers.origin)),
  })
  const signedInUser = async (socket) => {
    const req = socket.request
    req.get = (name) => req.headers[name]
    cookieParser()(req, {}, () => {})
    req.user = undefined
    await authenticate(config)(req, null, (err) => { if (err) throw err })
    return req.user
  }
  // Every heartbeat needs the movie's length; looking it up once every half minute is enough.
  const durations = new Map()
  const durationOf = async (movieId) => {
    const key = String(movieId)
    const hit = durations.get(key)
    if (hit && Date.now() - hit.at < DURATION_CACHE_MS) return hit.value
    const value = (await pickPlayableAsset(movieId))?.durationSeconds ?? null
    if (durations.size > 500) durations.clear()
    durations.set(key, { value, at: Date.now() })
    return value
  }
  const limit = createRateLimit([[60, 10_000]]) // per user, across all their tabs
  const open = new Map() // userId -> number of sockets

  io.use(async (socket, next) => {
    try {
      const user = await signedInUser(socket)
      if (!user) return next(new Error('unauthorized'))
      socket.data.userId = String(user._id)
      if ((open.get(socket.data.userId) ?? 0) >= MAX_SOCKETS_PER_USER) return next(new Error('too many connections'))
      next()
    } catch (err) {
      console.error(`Watch Party connection check failed: ${err.message}`)
      next(new Error('unavailable'))
    }
  })

  io.on('connection', (socket) => {
    const { userId } = socket.data
    open.set(userId, (open.get(userId) ?? 0) + 1)
    // A signed-out, suspended or expired session must stop receiving, even if it never sends anything.
    const endSession = () => { socket.emit('session:expired'); socket.disconnect(true) }
    const check = setInterval(() => signedInUser(socket).then((user) => { if (!user) endSession() }, () => {}), config.partySessionCheckMs ?? SESSION_CHECK_MS)
    check.unref()
    socket.on('disconnect', () => {
      clearInterval(check)
      if (open.get(userId) > 1) open.set(userId, open.get(userId) - 1)
      else open.delete(userId)
    })

    attachSocial(io, socket, signedInUser)
    let queue = Promise.resolve() // one at a time per socket, so a later seek can never be overwritten by an earlier one
    const on = (event, handler) => socket.on(event, (payload, ack) => {
      if (typeof ack !== 'function') return
      if (!limit(userId)) return ack({ error: 'Too many requests.' })
      queue = queue.then(async () => {
        try {
          const { roomId } = payload ?? {}
          const user = await signedInUser(socket) // re-checked, so suspension and sign-out apply at once
          if (!user) { ack({ error: 'Please sign in again.', code: 'unauthorized' }); return endSession() }
          const room = typeof roomId === 'string' && isValidObjectId(roomId) && await WatchParty.findOne({ _id: roomId, 'participants.user': user._id })
          if (!room || ['ended', 'expired'].includes(statusOf(room))) {
            if (typeof roomId === 'string') socket.leave(roomId)
            return ack({ error: 'Room not available.' })
          }
          await keepAlive(room, user._id, config.partyHostGraceMs)
          if (room.status !== 'active') return ack({ error: 'The party has not started.' })
          ack(await handler({ room, user, duration: await durationOf(room.movie), payload }))
        } catch (err) {
          console.error(`Watch Party ${event} failed: ${err.message}`)
          ack({ error: 'Something went wrong.' })
        }
      })
    })

    on('playback:join', async ({ room, duration }) => {
      await socket.join(room.id)
      return { state: view(room, duration) }
    })

    on('playback:update', async ({ room, user, duration, payload: { position, playing } }) => {
      if (String(room.host) !== String(user._id)) return { error: 'Only the host can control playback.' }
      if (typeof playing !== 'boolean' || !Number.isFinite(position) || position < 0 || (duration && position > duration + 1)) return { error: 'Invalid playback request.' }
      const next = await WatchParty.findOneAndUpdate(
        { _id: room._id, host: user._id },
        { $set: { 'playback.position': position, 'playback.playing': playing, 'playback.at': Date.now(), 'playback.by': user._id, lastActivityAt: new Date() }, $inc: { 'playback.version': 1 } },
        { returnDocument: 'after' },
      )
      if (!next) return { error: 'Only the host can control playback.' }
      const members = new Set(next.participants.map((p) => String(p.user)))
      for (const s of await io.in(next.id).fetchSockets()) if (!members.has(s.data.userId)) s.leave(next.id)
      const state = view(next, duration)
      socket.to(next.id).emit('playback:state', state)
      return { state }
    })
  })
  return io
}
