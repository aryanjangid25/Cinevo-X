import { Movie, User, WatchParty } from '../models/index.js'
import { AVAILABLE_MOVIE, findAvailableMovie, pickPlayableAsset } from '../services/playback.js'
import { comparePassword, hashPassword } from '../services/auth.js'
import * as rules from '../services/watchPartyRules.js'
import { keepAlive, successor } from '../services/watchPartyHost.js'
import * as social from '../realtime/social.js'
import { HttpError } from '../utils/httpError.js'
import { bodyOf } from '../validators/common.js'

const HOUR = 3_600_000
const MAX_HOSTED = 3
const OPEN = ['waiting', 'active']
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)
const expiry = (hours) => {
  const expiresAt = new Date(Date.now() + hours * HOUR)
  return { expiresAt, purgeAt: new Date(expiresAt.getTime() + rules.PURGE_AFTER_MS) }
}

const nameOf = async (userId) => (await User.findById(userId))?.name ?? 'Someone'

async function availableMovie(tmdbId) {
  const found = await findAvailableMovie(tmdbId)
  if (!found) throw new HttpError(422, 'That movie is not available for a Watch Party.')
  return found.movie
}

const stillAvailable = async (movieId) =>
  Boolean(await Movie.exists({ _id: movieId, ...AVAILABLE_MOVIE }) && await pickPlayableAsset(movieId))

const movieCard = (m) => m && ({
  id: m.tmdbId, title: m.title, overview: m.overview, posterPath: m.posterPath ?? null, year: m.releaseYear ?? null,
  runtime: m.runtime ?? null, genres: m.genres.map((g) => g.name),
})

async function view(roomId, userId) {
  const room = await WatchParty.findById(roomId).select('+passwordHash')
    .populate('participants.user', 'name avatar').populate('attendees', 'name avatar').populate('movie', '-videoAssets')
  const status = rules.statusOf(room)
  const available = Boolean(room.movie) && await stillAvailable(room.movie._id)
  return {
    id: room.id,
    code: room.code,
    status,
    isHost: same(room.host, userId),
    isLocked: room.isLocked,
    hasPassword: Boolean(room.passwordHash),
    participantLimit: room.participantLimit,
    expiresAt: room.expiresAt,
    startedAt: room.startedAt ?? null,
    endedAt: room.endedAt ?? null,
    attendees: room.attendees.map((u) => ({ id: u.id, name: u.name, avatar: u.avatar })),
    movie: movieCard(room.movie),
    movieAvailable: available,
    startBlocker: rules.startBlocker(room, available),
    participants: room.participants.filter((p) => p.user).map((p) => ({
      id: String(p.user._id), name: p.user.name, avatar: p.user.avatar, ready: p.ready, isHost: same(room.host, p.user), isYou: same(p.user, userId),
    })),
  }
}

// The room, only for people in it (others get the same 404 as a missing room).
async function memberRoom(req, { host = false, open = true } = {}) {
  const room = await WatchParty.findOne({ _id: req.params.id, 'participants.user': req.user._id }).select('+passwordHash')
  if (!room) throw new HttpError(404, 'Room not found.')
  if (host && !same(room.host, req.user)) throw new HttpError(403, 'Only the host can do that.')
  const status = rules.statusOf(room)
  if (open && (status === 'ended' || status === 'expired')) throw new HttpError(410, `This room has ${status === 'ended' ? 'ended' : 'expired'}.`)
  return room
}

async function save(room) {
  room.lastActivityAt = new Date()
  try {
    await room.save()
  } catch (err) {
    if (err.name === 'VersionError') throw new HttpError(409, 'The room just changed. Please try again.')
    throw err
  }
}

const end = (room) => {
  room.status = 'ended'
  room.endedAt = new Date()
  room.purgeAt = new Date(Date.now() + rules.PURGE_AFTER_MS)
}

export const createRoom = (config) => async (req, res) => {
  const { tmdbId, password, participantLimit, expiresInHours = 6 } = bodyOf(req)
  const movie = await availableMovie(tmdbId)
  const now = Date.now()
  const hosting = await WatchParty.countDocuments({ host: req.user._id, status: { $in: OPEN }, expiresAt: { $gt: now }, lastActivityAt: { $gt: now - rules.IDLE_MS } })
  if (hosting >= MAX_HOSTED) throw new HttpError(409, `You already host ${MAX_HOSTED} open rooms. End one first.`)
  const fields = {
    host: req.user._id, movie: movie._id, participants: [{ user: req.user._id, seenAt: new Date() }], participantLimit,
    passwordHash: password ? await hashPassword(password, config) : undefined, ...expiry(expiresInHours),
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const room = await WatchParty.create({ ...fields, code: rules.generateCode() })
      return res.status(201).json(await view(room._id, req.user._id))
    } catch (err) {
      if (err.code !== 11000) throw err // 11000: code collision, so draw another
    }
  }
  throw new HttpError(503, 'Could not create a room. Please try again.')
}

async function byCode(raw) {
  const code = rules.normalizeCode(raw)
  if (!rules.isCode(code)) throw new HttpError(400, 'That is not a valid room code.')
  const room = await WatchParty.findOne({ code }).select('+passwordHash')
  if (!room) throw new HttpError(404, 'No room exists with that code.')
  return room
}

// What someone holding a code may see before joining.
export async function previewCode(req, res) {
  const room = await byCode(req.params.code)
  const isMember = room.participants.some((p) => same(p.user, req.user))
  const status = rules.statusOf(room)
  const closed = status === 'ended' || status === 'expired'
  const refusal = isMember && !closed ? null : rules.joinRefusal(room, req.user._id)
  if (refusal) throw new HttpError(refusal[0], refusal[1])
  await room.populate([{ path: 'host', select: 'name' }, { path: 'movie', select: '-videoAssets' }])
  res.json({ code: room.code, isMember, hasPassword: Boolean(room.passwordHash), hostName: room.host?.name ?? 'Someone', movie: movieCard(room.movie) })
}

export async function joinRoom(req, res) {
  const { code, password } = bodyOf(req)
  const room = await byCode(code)
  const userId = req.user._id
  const isMember = room.participants.some((p) => same(p.user, userId))
  const status = rules.statusOf(room)
  if (isMember && status !== 'ended' && status !== 'expired') return res.json({ ...(await view(room._id, userId)), alreadyJoined: true })
  const refusal = rules.joinRefusal(room, userId)
  if (refusal) throw new HttpError(refusal[0], refusal[1])
  if (room.passwordHash && !(password && await comparePassword(password, room.passwordHash))) {
    throw new HttpError(403, password ? 'Wrong room password.' : 'This room needs a password.')
  }
  // One atomic update, so simultaneous joins cannot exceed the limit or add someone twice.
  const result = await WatchParty.updateOne(
    {
      _id: room._id, status: { $in: OPEN }, isLocked: false, removed: { $ne: userId }, 'participants.user': { $ne: userId },
      $expr: { $lt: [{ $size: '$participants' }, '$participantLimit'] },
    },
    { $push: { participants: { user: userId, seenAt: new Date() } }, $set: { lastActivityAt: new Date() }, $inc: { __v: 1 } },
  )
  if (!result.modifiedCount) throw new HttpError(409, 'The room just changed. Please try again.')
  await WatchParty.updateOne({ _id: room._id, status: 'active' }, { $addToSet: { attendees: userId } })
  const after = await WatchParty.findById(room._id)
  await social.notify(after, `${req.user.name} joined the party.`)
  await social.changed(after, 'participant:joined')
  res.json(await view(room._id, userId))
}

export const getRoom = (config) => async (req, res) => {
  const room = await memberRoom(req, { open: false })
  // The room page polls this, which keeps a room in use from expiring as idle (written at most once a minute),
  // shows that this member is still here, and replaces a host who has been gone too long.
  if (!['ended', 'expired'].includes(rules.statusOf(room))) {
    if (Date.now() - room.lastActivityAt > 60_000) await WatchParty.updateOne({ _id: room._id }, { $set: { lastActivityAt: new Date() } })
    await keepAlive(room, req.user._id, config.partyHostGraceMs)
  }
  res.set('Cache-Control', 'no-store')
  res.json(await view(room._id, req.user._id))
}

export const updateRoom = (config) => async (req, res) => {
  const room = await memberRoom(req, { host: true })
  const { isLocked, participantLimit, password, expiresInHours, tmdbId } = bodyOf(req)
  const notes = []
  if (isLocked !== undefined && isLocked !== room.isLocked) notes.push(isLocked ? 'The host locked the room.' : 'The host unlocked the room.')
  if (isLocked !== undefined) room.isLocked = isLocked
  if (participantLimit !== undefined) {
    if (participantLimit < room.participants.length) throw new HttpError(400, 'The limit is below the number of people already here.')
    room.participantLimit = participantLimit
  }
  if (password !== undefined) room.passwordHash = password ? await hashPassword(password, config) : undefined
  if (expiresInHours !== undefined) room.set(expiry(expiresInHours))
  if (tmdbId !== undefined) {
    if (room.status !== 'waiting') throw new HttpError(409, 'The movie cannot change after the party starts.')
    const movie = await availableMovie(tmdbId)
    if (!same(room.movie, movie)) {
      room.movie = movie._id
      room.participants.forEach((p) => { p.ready = false })
      notes.push(`The host picked a new movie: ${movie.title}.`)
    }
  }
  await save(room)
  for (const note of notes) await social.notify(room, note)
  await social.changed(room)
  res.json(await view(room._id, req.user._id))
}

export async function setReady(req, res) {
  const room = await memberRoom(req)
  const { ready } = bodyOf(req)
  // The document as it was just before THIS update, so exactly one request sees the room become ready,
  // however many people press the button at once.
  const before = await WatchParty.findOneAndUpdate(
    { _id: room._id, 'participants.user': req.user._id },
    { $set: { 'participants.$.ready': ready, lastActivityAt: new Date() }, $inc: { __v: 1 } },
    { returnDocument: 'before' },
  )
  if (before) {
    const wasReady = rules.statusOf(before) === 'ready'
    before.participants.find((p) => same(p.user, req.user)).ready = ready
    if (!wasReady && rules.statusOf(before) === 'ready') await social.notify(before, 'Everyone is ready.')
    await social.changed(before)
  }
  res.json(await view(room._id, req.user._id))
}

// Phase 2 hooks playback in here: the room becomes "active"; nothing is played or synchronised yet.
export async function startRoom(req, res) {
  const room = await memberRoom(req, { host: true })
  const blocker = rules.startBlocker(room, await stillAvailable(room.movie))
  if (blocker) throw new HttpError(409, blocker)
  room.status = 'active'
  room.startedAt = new Date()
  room.attendees = room.participants.map((p) => p.user)
  await save(room)
  await social.notify(room, 'The party has started.')
  await social.changed(room)
  res.json(await view(room._id, req.user._id))
}

export async function removeParticipant(req, res) {
  const room = await memberRoom(req, { host: true })
  const { userId } = req.params
  if (same(userId, req.user)) throw new HttpError(400, 'Use "Leave" or "End room" for yourself.')
  if (!room.participants.some((p) => same(p.user, userId))) throw new HttpError(404, 'That person is not in the room.')
  const name = await nameOf(userId)
  room.participants = room.participants.filter((p) => !same(p.user, userId))
  room.removed.addToSet(userId)
  await save(room)
  await social.drop(room.id, userId, 'removed')
  await social.notify(room, `${name} was removed by the host.`)
  await social.changed(room, 'participant:left')
  res.json(await view(room._id, req.user._id))
}

// A leaving host hands the room to the longest-standing participant who is present; the last person out ends it.
export const leaveRoom = (config) => async (req, res) => {
  const room = await memberRoom(req, { open: false })
  const open = !['ended', 'expired'].includes(rules.statusOf(room))
  const wasHost = same(room.host, req.user)
  room.participants = room.participants.filter((p) => !same(p.user, req.user))
  if (!room.participants.length) end(room)
  else if (wasHost) room.host = successor(room, config.partyHostGraceMs)
  await save(room)
  await social.drop(room.id, req.user._id, 'left')
  if (open && room.participants.length) {
    await social.notify(room, `${req.user.name} left the party.`)
    if (wasHost) await social.notify(room, `${await nameOf(room.host)} is now the host.`)
    await social.changed(room, wasHost ? 'host:changed' : 'participant:left')
  }
  res.status(204).end()
}

export async function endRoom(req, res) {
  const room = await memberRoom(req, { host: true })
  end(room)
  await save(room)
  await social.notify(room, 'The host ended the party.')
  await social.changed(room)
  res.json(await view(room._id, req.user._id))
}

export async function transferHost(req, res) {
  const room = await memberRoom(req, { host: true })
  const { userId } = bodyOf(req)
  if (same(userId, req.user)) throw new HttpError(400, 'You are already the host.')
  if (!room.participants.some((p) => same(p.user, userId))) throw new HttpError(404, 'That person is not in the room.')
  // Atomic: only the current host can hand over, and only to someone still in the room.
  const next = await WatchParty.findOneAndUpdate(
    { _id: room._id, host: req.user._id, 'participants.user': userId },
    { $set: { host: userId, lastActivityAt: new Date() }, $inc: { __v: 1 } },
    { returnDocument: 'after' },
  )
  if (!next) throw new HttpError(409, 'The room just changed. Please try again.')
  await social.notify(next, `${await nameOf(userId)} is now the host.`)
  await social.changed(next, 'host:changed')
  res.json(await view(next._id, req.user._id))
}
