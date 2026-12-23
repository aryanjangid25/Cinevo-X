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
  io.use(async (socket, next) => {
    try { next((await signedInUser(socket)) ? undefined : new Error('unauthorized')) } catch { next(new Error('unavailable')) }
  })

  io.on('connection', (socket) => {
    attachSocial(io, socket, signedInUser)
    let recent = []
    const on = (event, handler) => socket.on(event, async (payload, ack) => {
      if (typeof ack !== 'function') return
      const now = Date.now()
      recent = recent.filter((t) => now - t < 10_000)
      if (recent.push(now) > 30) return ack({ error: 'Too many requests.' })
      try {
        const { roomId } = payload ?? {}
        const user = await signedInUser(socket) // re-checked, so suspension and sign-out apply at once
        const room = user && isValidObjectId(roomId) && await WatchParty.findOne({ _id: roomId, 'participants.user': user._id })
        if (!room || ['ended', 'expired'].includes(statusOf(room))) {
          socket.leave(String(roomId))
          return ack({ error: 'Room not available.' })
        }
        if (room.status !== 'active') return ack({ error: 'The party has not started.' })
        const duration = (await pickPlayableAsset(room.movie))?.durationSeconds ?? null
        ack(await handler({ room, user, duration, payload }))
      } catch { ack({ error: 'Something went wrong.' }) }
    })

    on('playback:join', async ({ room, duration }) => {
      socket.data.userId = String(socket.request.user._id)
      await socket.join(room.id)
      return { state: view(room, duration) }
    })

    on('playback:update', async ({ room, user, duration, payload: { position, playing } }) => {
      if (String(room.host) !== String(user._id)) return { error: 'Only the host can control playback.' }
      if (typeof playing !== 'boolean' || !Number.isFinite(position) || position < 0 || (duration && position > duration + 1)) return { error: 'Invalid playback request.' }
      const next = await WatchParty.findOneAndUpdate(
        { _id: room._id, host: user._id },
        { $set: { 'playback.position': position, 'playback.playing': playing, 'playback.at': Date.now(), 'playback.by': user._id, lastActivityAt: new Date() }, $inc: { 'playback.version': 1 } },
        { new: true },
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
