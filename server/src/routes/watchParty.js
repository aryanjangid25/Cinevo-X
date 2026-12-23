import { Router } from 'express'
import { body } from 'express-validator'
import * as c from '../controllers/watchPartyController.js'
import { requireAuth } from '../middleware/auth.js'
import { limiter } from '../middleware/rateLimit.js'
import { objectIdParam, validate } from '../validators/common.js'

const tmdbId = () => body('tmdbId').isInt({ min: 1, max: 999_999_999 }).withMessage('Choose a movie.').toInt()
const password = () => body('password').optional().isString().isLength({ max: 64 }).custom((v) => v === '' || v.length >= 4).withMessage('Use 4 to 64 characters.')
const limit = body('participantLimit').optional().isInt({ min: 2, max: 20 }).withMessage('Choose 2 to 20 people.').toInt()
const hours = body('expiresInHours').optional().isInt({ min: 1, max: 24 }).withMessage('Choose 1 to 24 hours.').toInt()
const flag = (name) => body(name).isBoolean({ strict: true }).withMessage('Must be true or false.')

export function createWatchPartyRouter({ config }) {
  const router = Router()
  router.use(requireAuth)
  // Slows down guessing of room codes and passwords.
  const guard = limiter({ windowMs: 60_000, limit: 20 })
  const id = objectIdParam()
  router.get('/code/:code', guard, c.previewCode)
  router.post('/join', guard, body('code').isString().isLength({ min: 1, max: 20 }).withMessage('Enter a room code.'), password(), validate, c.joinRoom)
  router.post('/rooms', tmdbId(), password(), limit, hours, validate, c.createRoom(config))
  router.get('/rooms/:id', id, validate, c.getRoom)
  router.patch('/rooms/:id', id, flag('isLocked').optional(), password(), limit, hours, tmdbId().optional(), validate, c.updateRoom(config))
  router.put('/rooms/:id/ready', id, flag('ready'), validate, c.setReady)
  router.post('/rooms/:id/start', id, validate, c.startRoom)
  router.post('/rooms/:id/leave', id, validate, c.leaveRoom)
  router.post('/rooms/:id/end', id, validate, c.endRoom)
  router.post('/rooms/:id/host', id, body('userId').isMongoId().withMessage('Choose a participant.'), validate, c.transferHost)
  router.delete('/rooms/:id/participants/:userId', id, objectIdParam('userId'), validate, c.removeParticipant)
  return router
}
