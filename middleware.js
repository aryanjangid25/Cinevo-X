// Vercel Routing Middleware. Tells the API which visitor a request came from, so that rate limits count people
// and not Vercel's own servers. Does nothing until PROXY_SECRET is set (same value on Vercel and on Render);
// until then requests take the ordinary rewrite in vercel.json.
import { ipAddress, next, rewrite } from '@vercel/functions'

const API = 'https://cineverse-api-0ys0.onrender.com'

export const config = { matcher: '/api/((?!socket.io).*)' } // the Watch Party socket is not rate limited here

export default function middleware(request) {
  const secret = process.env.PROXY_SECRET
  if (!secret) return next()
  const { pathname, search } = new URL(request.url)
  const headers = new Headers(request.headers)
  headers.set('x-proxy-secret', secret) // set() replaces anything the visitor sent under these names
  headers.set('x-client-ip', ipAddress(request) ?? '')
  return rewrite(new URL(pathname + search, API), { request: { headers } })
}
