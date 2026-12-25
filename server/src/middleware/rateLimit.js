import { createHash, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'

// One visitor's address. ipKeyGenerator groups IPv6 by network, because one home connection owns a huge range
// of addresses and could otherwise start a fresh count with each request.
export const clientKey = (req) => ipKeyGenerator(proxiedIp(req) || req.get('cf-connecting-ip') || req.ip)

// Through Vercel, the addresses above are Vercel's, shared by many visitors. Our Vercel middleware (middleware.js)
// sends the visitor's address with a shared secret; without the right secret the header is ignored, because
// anyone can call the API directly and type any address into it.
const digest = (value) => createHash('sha256').update(value).digest()
function proxiedIp(req) {
  const secret = process.env.PROXY_SECRET
  const sent = req.get('x-proxy-secret')
  if (!secret || !sent || !timingSafeEqual(digest(sent), digest(secret))) return null
  const ip = req.get('x-client-ip')
  return isIP(ip ?? '') ? ip : null
}

export const tooMany = (_req, res) =>
  res.status(429).json({ error: { status: 429, message: 'Too many requests. Please slow down.' } })

export const limiter = (options) =>
  rateLimit({ standardHeaders: 'draft-7', legacyHeaders: false, handler: tooMany, keyGenerator: clientKey, ...options })
