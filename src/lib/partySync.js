// Drift rules (seconds): under 0.5 ignore, up to 2 adjust speed by 5%, beyond that seek.
export const expectedPosition = (state, received, now) =>
  Math.min(state.position + (state.playing ? (now - received) / 1000 : 0), state.duration || Infinity)

export function correction(current, target, playing) {
  const drift = target - current
  if (Math.abs(drift) > (playing ? 2 : 0.5)) return { seek: target, rate: 1 }
  return { seek: null, rate: playing && Math.abs(drift) > 0.5 ? (drift > 0 ? 1.05 : 0.95) : 1 }
}
