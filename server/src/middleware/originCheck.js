import { HttpError } from '../utils/httpError.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// CSRF defence for cookie authentication. Browsers always attach an Origin header to cross-site
// state-changing requests, so a POST/PUT/PATCH/DELETE that names an origin outside the allow-list is
// refused. Requests with no Origin (curl, server-to-server) carry no browser cookies by definition.
export const requireTrustedOrigin = (config) => (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next()
  const origin = req.get('origin')
  if (origin && !config.clientOrigins.includes(origin)) return next(new HttpError(403, 'Request origin is not allowed.'))
  next()
}
