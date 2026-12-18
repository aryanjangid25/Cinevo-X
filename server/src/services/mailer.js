import nodemailer from 'nodemailer'

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Returns { sendPasswordReset({ to, name, link, minutes }) }. With SMTP_HOST set it sends real e-mail.
// Without it, development prints the link to the server console; production logs a warning and sends nothing.
export function createMailer(config) {
  const { host, port, secure, user, pass, from } = config.mail
  if (!host) {
    return {
      configured: false,
      async sendPasswordReset({ to, link }) {
        if (config.isProduction) console.warn('Password reset requested but SMTP is not configured (SMTP_HOST). No e-mail was sent.')
        else console.log(`[dev mail] Password reset link for ${to}: ${link}`)
      },
    }
  }
  const transport = nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass } : undefined })
  return {
    configured: true,
    async sendPasswordReset({ to, name, link, minutes }) {
      await transport.sendMail({
        from,
        to,
        subject: 'Reset your CineVerse password',
        text: `Hi ${name},\n\nUse this link to choose a new password (valid for ${minutes} minutes):\n${link}\n\nIf you did not ask for this, you can ignore this e-mail; your password will not change.`,
        html: `<p>Hi ${escapeHtml(name)},</p><p><a href="${escapeHtml(link)}">Choose a new password</a> (valid for ${minutes} minutes).</p><p>If you did not ask for this, you can ignore this e-mail; your password will not change.</p>`,
      })
    },
  }
}
