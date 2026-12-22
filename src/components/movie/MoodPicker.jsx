import { Link } from 'react-router-dom'
import { Brain, Eye, Laugh, Search, Sun, Zap } from 'lucide-react'
import { MOODS } from '../../lib/moods'

const LOOK = {
  comedy: [Laugh, 'from-amber-500/35'],
  action: [Zap, 'from-red-500/35'],
  'mind-bending': [Brain, 'from-violet-500/40'],
  thriller: [Eye, 'from-emerald-500/30'],
  'feel-good': [Sun, 'from-pink-500/35'],
  mystery: [Search, 'from-sky-500/35'],
}

// Links, so choosing a mood is a client-side navigation: shareable, and no page reload.
export default function MoodPicker({ active }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {MOODS.map(({ id, label }) => {
        const [Icon, tint] = LOOK[id]
        return (
          <li key={id}>
            <Link to={`/moods?mood=${id}`} replace={Boolean(active)} preventScrollReset={Boolean(active)} aria-current={active === id ? 'true' : undefined}
              className={`flex h-24 flex-col justify-between rounded-xl bg-gradient-to-br ${tint} to-surface p-3 font-bold transition hover:-translate-y-0.5 motion-reduce:transform-none ${active === id ? 'ring-2 ring-amber' : 'ring-1 ring-white/10 hover:ring-white/35'}`}>
              <Icon size={24} aria-hidden="true" />
              {label}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
