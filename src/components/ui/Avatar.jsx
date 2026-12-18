// Preset avatars: the user's initial on a coloured gradient. Keys match AVATAR_PRESETS on the server.
export const AVATARS = {
  amber: 'from-amber to-ember text-ink',
  ember: 'from-orange-500 to-red-600 text-white',
  violet: 'from-violet-400 to-fuchsia-600 text-white',
  teal: 'from-teal-300 to-emerald-600 text-ink',
  rose: 'from-rose-400 to-pink-600 text-white',
  sky: 'from-sky-300 to-blue-600 text-ink',
  lime: 'from-lime-300 to-green-600 text-ink',
  slate: 'from-slate-400 to-slate-700 text-white',
}

const sizes = { sm: 'size-8 text-sm', md: 'size-10 text-base', xl: 'size-24 text-4xl' }

export default function Avatar({ user, preset = user?.avatar, size = 'md', className = '' }) {
  const initial = (user?.name?.trim()?.[0] ?? '?').toUpperCase()
  return (
    <span aria-hidden="true" className={`inline-grid shrink-0 select-none place-items-center rounded-full bg-gradient-to-br font-display font-extrabold ${AVATARS[preset] ?? AVATARS.amber} ${sizes[size]} ${className}`}>
      {initial}
    </span>
  )
}
