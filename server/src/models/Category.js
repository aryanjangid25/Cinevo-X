import mongoose from 'mongoose'
import { cleanJson } from './plugins.js'

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9]+(-[a-z0-9]+)*$/ },
    // Links the category to a TMDB genre so TMDB movies can be grouped under it.
    tmdbGenreId: { type: Number, unique: true, sparse: true },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
)

categorySchema.index({ isActive: 1, sortOrder: 1, name: 1 })
cleanJson(categorySchema)

export const Category = mongoose.models.Category || mongoose.model('Category', categorySchema)
