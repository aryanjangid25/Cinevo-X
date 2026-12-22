import { body } from 'express-validator'
import { AVATAR_PRESETS, MAX_FAVOURITE_GENRES } from '../models/User.js'

export const PASSWORD_MAX_BYTES = 72 // bcrypt ignores everything after 72 bytes

export const emailField = (name = 'email') =>
  body(name)
    .isString().withMessage('Email is required.').bail()
    .trim().toLowerCase()
    .isLength({ max: 254 }).withMessage('Email is too long.').bail()
    .isEmail().withMessage('Enter a valid email address.')

export const nameField = () =>
  body('name')
    .isString().withMessage('Name is required.').bail()
    .trim()
    .isLength({ min: 2, max: 60 }).withMessage('Name must be 2 to 60 characters.').bail()
    .custom((v) => !/[<>]/.test(v)).withMessage('Name cannot contain < or >.')

// Policy for NEW passwords (registration, reset, change). Login only checks that something was sent.
export const newPasswordField = (name = 'password') =>
  body(name)
    .isString().withMessage('Password is required.').bail()
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters.').bail()
    .custom((v) => Buffer.byteLength(v, 'utf8') <= PASSWORD_MAX_BYTES).withMessage(`Password is too long (maximum ${PASSWORD_MAX_BYTES} bytes).`).bail()
    .custom((v) => /[A-Za-z]/.test(v) && /\d/.test(v)).withMessage('Password must include at least one letter and one number.')

export const currentPasswordField = (name = 'password') =>
  body(name).isString().withMessage('Password is required.').bail().isLength({ min: 1, max: 200 }).withMessage('Password is required.')

export const registerRules = [nameField(), emailField(), newPasswordField()]
export const loginRules = [emailField(), currentPasswordField()]
export const forgotRules = [emailField()]
export const resetRules = [
  body('token').isString().withMessage('Reset token is required.').bail().matches(/^[a-f0-9]{64}$/).withMessage('This reset link is invalid or has expired.'),
  newPasswordField(),
]
export const profileRules = [
  nameField().optional(),
  body('avatar').optional().isIn(AVATAR_PRESETS).withMessage('Choose one of the available avatars.'),
  // An empty list clears the preference. TMDB genre ids are small positive whole numbers.
  body('favouriteGenres').optional()
    .custom((v) => Array.isArray(v) && v.length <= MAX_FAVOURITE_GENRES && new Set(v).size === v.length && v.every((id) => Number.isInteger(id) && id > 0 && id < 1_000_000))
    .withMessage(`Choose up to ${MAX_FAVOURITE_GENRES} different genres.`),
]
export const changePasswordRules = [
  currentPasswordField('currentPassword'),
  newPasswordField('newPassword'),
  body('newPassword').custom((v, { req }) => v !== req.body.currentPassword).withMessage('Choose a password different from your current one.'),
]
