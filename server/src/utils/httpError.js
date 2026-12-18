export class HttpError extends Error {
  constructor(status, message, { retryAfter, details } = {}) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.retryAfter = retryAfter
    this.details = details
  }
}
