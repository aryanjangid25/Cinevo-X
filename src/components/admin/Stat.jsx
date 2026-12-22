import { Link } from 'react-router-dom'

// One number the admin cares about, with a plain-language label and an optional note. With `to` it is a link to where the number comes from.
export default function Stat({ label, value, note, icon: Icon, to }) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-sm font-bold text-muted">{Icon && <span className="rounded-lg bg-amber/10 p-2 text-amber"><Icon size={16} aria-hidden="true" /></span>}{label}</span>
      <span className="mt-2 block font-display text-3xl font-extrabold tabular-nums">{value}</span>
      {note && <span className="mt-1 block text-sm text-muted">{note}</span>}
    </>
  )
  const base = 'flex h-full min-w-0 flex-col rounded-2xl border border-line bg-surface p-5'
  return to
    ? <Link to={to} className={`${base} transition hover:border-amber/50 hover:bg-raised`}>{body}</Link>
    : <div className={base}>{body}</div>
}
