// Small in-memory TTL cache that also de-duplicates concurrent identical requests,
// so a burst of visitors loading the homepage triggers one TMDB call, not hundreds.
export class TtlCache {
  constructor({ maxEntries = 500 } = {}) {
    this.maxEntries = maxEntries
    this.store = new Map()
    this.pending = new Map()
  }

  async wrap(key, ttlMs, load) {
    const hit = this.store.get(key)
    if (hit && hit.expires > Date.now()) return hit.value
    if (this.pending.has(key)) return this.pending.get(key)

    const promise = load()
      .then((value) => {
        this.set(key, value, ttlMs)
        return value
      })
      .finally(() => this.pending.delete(key))
    this.pending.set(key, promise)
    return promise
  }

  set(key, value, ttlMs) {
    if (this.store.size >= this.maxEntries) {
      // Map keeps insertion order, so the first key is the oldest.
      this.store.delete(this.store.keys().next().value)
    }
    this.store.set(key, { value, expires: Date.now() + ttlMs })
  }

  clear() {
    this.store.clear()
  }
}
