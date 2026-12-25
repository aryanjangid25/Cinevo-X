import { ipKeyGenerator, rateLimit } from 'express-rate-limit'

// One visitor's address. ipKeyGenerator groups IPv6 by network, because one home connection owns a huge range
// of addresses and could otherwise start a fresh count with each request.
export const clientKey = (req) => ipKeyGenerator(req.get('cf-connecting-ip') || req.ip)

export const tooMany = (_req, res) =>
  res.status(429).json({ error: { status: 429, message: 'Too many requests. Please slow down.' } })

export const limiter = (options) =>
  rateLimit({ standardHeaders: 'draft-7', legacyHeaders: false, handler: tooMany, keyGenerator: clientKey, ...options })
