// Shared JSON output: expose `id` instead of `_id`, drop `__v` and any hidden fields.
export function cleanJson(schema, hidden = []) {
  schema.set('toJSON', {
    versionKey: false,
    transform(_doc, ret) {
      ret.id = String(ret._id)
      delete ret._id
      for (const key of hidden) delete ret[key]
      return ret
    },
  })
}

export const TMDB_IMAGE_PATH = /^\/[A-Za-z0-9_.-]+\.(jpg|jpeg|png|webp)$/i
