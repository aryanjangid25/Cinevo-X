// Who is still here, and who hosts when the host is gone. Everything that matters is stored in MongoDB and checked
// when a member polls or sends a heartbeat, so no server timer has to survive a restart or a sleeping host plan.
import { WatchParty } from '../models/index.js'
import * as social from '../realtime/social.js'

export const HOST_GRACE_MS = 120_000 // also covers a background tab whose timers the browser slows to once a minute

const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)

// Present: holds a live chat connection here, or was seen within the grace period.
const isPresent = (room, p, cutoff) => social.isConnected(room.id, String(p.user)) || (p.seenAt && p.seenAt.getTime() >= cutoff)

// The longest-standing participant who is present, otherwise the longest-standing one.
export const successor = (room, graceMs = HOST_GRACE_MS) =>
  (room.participants.find((p) => isPresent(room, p, Date.now() - graceMs)) ?? room.participants[0])?.user

// Call when `userId` (already verified as a member of this open room) shows they are here.
export async function keepAlive(room, userId, graceMs = HOST_GRACE_MS) {
  const now = Date.now()
  const me = room.participants.find((p) => same(p.user, userId))
  if (!me) return
  if (!me.seenAt || now - me.seenAt.getTime() > graceMs / 4) {
    me.seenAt = new Date(now)
    await WatchParty.updateOne({ _id: room._id, 'participants.user': userId }, { $set: { 'participants.$.seenAt': me.seenAt } })
  }

  const host = room.participants.find((p) => same(p.user, room.host))
  // Straight after a restart nobody has had a chance to reconnect, so wait a full grace period first.
  if (!host || same(host.user, userId) || isPresent(room, host, now - graceMs) || process.uptime() * 1000 < graceMs) return
  const next = successor(room, graceMs)
  if (!next || same(next, room.host)) return
  // Atomic: only one request wins, and not if the host has come back in the meantime.
  const updated = await WatchParty.findOneAndUpdate(
    { _id: room._id, host: room.host, participants: { $elemMatch: { user: room.host, seenAt: { $not: { $gte: new Date(now - graceMs) } } } }, 'participants.user': next },
    { $set: { host: next }, $inc: { __v: 1 } },
    { returnDocument: 'after' },
  ).populate('participants.user', 'name')
  if (!updated) return
  const name = updated.participants.find((p) => same(p.user, next))?.user?.name ?? 'Someone'
  updated.depopulate('participants.user')
  await social.notify(updated, `The host was disconnected. ${name} is now the host.`)
  await social.changed(updated, 'host:changed')
}
