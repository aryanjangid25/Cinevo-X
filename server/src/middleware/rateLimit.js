import { rateLimit } from 'express-rate-limit'

const keyGenerator = (req) => req.get('cf-connecting-ip') || req.ip

export const tooMany = (_req, res) =>
  res.status(429).json({ error: { status: 429, message: 'Too many requests. Please slow down.' } })

export const limiter = (options) =>
  rateLimit({ standardHeaders: 'draft-7', legacyHeaders: false, handler: tooMany, keyGenerator, ...options })
