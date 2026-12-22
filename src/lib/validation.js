// Client-side checks that mirror the server's rules (server/src/validators/auth.js) for instant feedback.
// The server is still the authority: it re-validates everything.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const rules = {
  name: (v) => {
    const name = v.trim()
    if (name.length < 2 || name.length > 60) return 'Name must be 2 to 60 characters.'
    return /[<>]/.test(name) ? 'Name cannot contain < or >.' : ''
  },
  email: (v) => (EMAIL.test(v.trim()) && v.trim().length <= 254 ? '' : 'Enter a valid email address.'),
  required: (label) => (v) => (v ? '' : `${label} is required.`),
  newPassword: (v) => {
    if (v.length < 8) return 'Password must be at least 8 characters.'
    if (new TextEncoder().encode(v).length > 72) return 'Password is too long (maximum 72 bytes).'
    return /[A-Za-z]/.test(v) && /\d/.test(v) ? '' : 'Password must include at least one letter and one number.'
  },
  confirm: (field) => (v, all) => (v && v === all[field] ? '' : 'Passwords do not match.'),
}

// The same password rules as a live checklist. `newPassword` above stays the check that blocks submission.
export const PASSWORD_REQUIREMENTS = [
  { label: 'At least 8 characters', test: (v) => v.length >= 8 },
  { label: 'At least one letter', test: (v) => /[A-Za-z]/.test(v) },
  { label: 'At least one number', test: (v) => /\d/.test(v) },
]
