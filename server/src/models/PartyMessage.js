import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// Watch Party chat history: messages, host announcements and room notifications. Reactions are never stored.
const schema = new mongoose.Schema(
  {
    room: { type: ObjectId, ref: 'WatchParty', required: true },
    kind: { type: String, enum: ['chat', 'announcement', 'system'], default: 'chat' },
    text: { type: String, required: true, maxlength: 500 },
    user: { type: ObjectId, ref: 'User' }, // absent on system messages
    name: String, // as it was when the message was sent
    avatar: String,
    key: String, // the sender's id for this submission, so a retry or double send is stored once
    purgeAt: { type: Date, required: true },
  },
  { timestamps: true },
)
schema.index({ room: 1, _id: -1 })
schema.index({ room: 1, user: 1, key: 1 }, { unique: true, partialFilterExpression: { key: { $type: 'string' } } })
schema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 })

export const PartyMessage = mongoose.models.PartyMessage || mongoose.model('PartyMessage', schema)
