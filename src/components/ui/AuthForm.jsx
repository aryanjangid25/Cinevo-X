import { Link, useLocation } from 'react-router-dom'
import AuthShell from './AuthShell'
import FieldsForm from './FieldsForm'

// Centred card used by the login, signup and password-reset pages.
export default function AuthForm({ title, intro, fields, submitLabel, busyLabel, onSubmit, alt, children }) {
  // Set when a visitor was sent here by a feature that needs an account (e.g. the My List button).
  const notice = useLocation().state?.notice
  return (
    <AuthShell>
      <div className="rounded-3xl border border-line bg-surface/90 p-6 shadow-2xl shadow-black/50 backdrop-blur sm:p-8">
        <p className="mb-5 flex items-center gap-2">
          <img src="/favicon.svg" alt="" className="size-8" />
          <span className="font-display text-lg font-extrabold tracking-tight">Cinevo<span className="text-amber">-X</span></span>
        </p>
        <h1 className="text-3xl font-extrabold">{title}</h1>
        {intro && <p className="mt-2 text-sm text-muted">{intro}</p>}
        {notice && typeof notice === 'string' && <p role="status" className="mt-4 rounded-xl border border-amber/40 bg-amber/10 px-3.5 py-3 text-sm font-bold text-amber">{notice}</p>}
        <div className="mt-6">
          <FieldsForm fields={fields} submitLabel={submitLabel} busyLabel={busyLabel} onSubmit={onSubmit}>{children}</FieldsForm>
        </div>
        {alt && <p className="mt-6 border-t border-line pt-5 text-center text-sm text-muted">{alt.text} <Link to={alt.to} className="font-bold text-amber hover:underline">{alt.label}</Link></p>}
      </div>
    </AuthShell>
  )
}
