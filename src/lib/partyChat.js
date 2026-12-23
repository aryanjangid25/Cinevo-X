// Pure helpers for the Watch Party chat and reactions.
export const MAX_MESSAGE = 500
export const KEEP_MESSAGES = 200
export const MAX_FLOATING = 6

export const REACTIONS = [
  ['love', '❤️', 'Love'], ['funny', '😂', 'Funny'], ['fire', '🔥', 'Amazing'], ['wow', '😮', 'Surprised'],
  ['clap', '👏', 'Applause'], ['popcorn', '🍿', 'Movie Time'], ['emotional', '😢', 'Emotional'], ['mindblown', '🤯', 'Mind Blown'],
]

// History (sent on every join, so also after a reconnect) and live messages, without duplicates, oldest first.
export function mergeMessages(current, incoming) {
  const byId = new Map(current.map((m) => [m.id, m]))
  for (const m of incoming) byId.set(m.id, m)
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)).slice(-KEEP_MESSAGES)
}

export function formatPartyDuration(startedAt, endedAt) {
  const minutes = Math.round((new Date(endedAt) - new Date(startedAt)) / 60_000)
  if (!startedAt || !endedAt || !Number.isFinite(minutes) || minutes < 0) return null
  if (minutes < 1) return 'Under a minute'
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}
