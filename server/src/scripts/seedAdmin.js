// Creates an administrator, or promotes an existing account to admin. Self-registration can only ever
// create ordinary users, so this is the one way to get the first admin.
//
//   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a-strong-passw0rd' npm run seed:admin
//
// ADMIN_PASSWORD is required when creating a new account and optional when promoting (if given, it
// replaces the account's password). ADMIN_NAME is optional. The password is never printed.
import { isDbConfigured, loadConfig } from '../config.js'
import { connectDb, disconnectDb } from '../db/connect.js'
import { User } from '../models/index.js'
import { hashPassword } from '../services/auth.js'

const config = loadConfig()
const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase()
const password = process.env.ADMIN_PASSWORD || ''
const name = (process.env.ADMIN_NAME || 'CineVerse Admin').trim()

const fail = (message) => { console.error(message); process.exit(1) }
if (!isDbConfigured(config)) fail('Set MONGODB_URI in server/.env first.')
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Set ADMIN_EMAIL to a valid e-mail address.')
if (password && (password.length < 8 || Buffer.byteLength(password) > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password))) {
  fail('ADMIN_PASSWORD must be 8-72 bytes and include a letter and a number.')
}

try {
  await connectDb(config)
  const existing = await User.findOne({ email })
  if (!existing && !password) fail('No account exists for that e-mail. Set ADMIN_PASSWORD to create it.')
  const set = { role: 'admin', status: 'active' }
  if (password) Object.assign(set, { passwordHash: await hashPassword(password, config), passwordChangedAt: new Date() })
  if (existing) {
    await User.updateOne({ _id: existing._id }, { $set: set, ...(password ? { $inc: { tokenVersion: 1 } } : {}) })
    console.log(`✓ ${email} is now an admin${password ? ' (password updated, other sessions signed out)' : ''}.`)
  } else {
    await User.create({ name, email, ...set })
    console.log(`✓ Created admin ${email}.`)
  }
} catch (err) {
  console.error('Failed:', err.message)
  process.exitCode = 1
} finally {
  await disconnectDb()
}
