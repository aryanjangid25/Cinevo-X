import { Bookmark, History, Star } from 'lucide-react'

const PERKS = [
  { icon: Bookmark, title: 'My List', text: 'Save the films you want to get to.' },
  { icon: History, title: 'Resume watching', text: 'Pick up from where you stopped.' },
  { icon: Star, title: 'Ratings and reviews', text: 'Keep track of what you thought.' },
]

// The cinematic backdrop and layout shared by every signed-out account page. Drawn with CSS only.
export default function AuthShell({ children }) {
  return (
    <div className="relative isolate flex min-h-dvh items-center overflow-hidden">
      <div aria-hidden="true" className="absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_65%,transparent)] bg-[radial-gradient(70%_55%_at_15%_20%,rgba(242,169,59,0.16),transparent_70%),radial-gradient(60%_60%_at_90%_85%,rgba(255,106,61,0.13),transparent_70%)]" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.018)_0_1px,transparent_1px_96px)] [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)]" />
      <div className="container-page grid items-center gap-12 pb-12 pt-24 lg:grid-cols-[1fr_28rem] lg:gap-20">
        <aside className="hidden max-w-lg lg:block">
          <p className="font-display text-5xl font-extrabold leading-[1.05] tracking-tight">Your next film night <span className="bg-gradient-to-r from-amber to-ember bg-clip-text text-transparent">starts here.</span></p>
          <ul className="mt-10 space-y-6">
            {PERKS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-start gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/5 text-amber"><Icon size={20} aria-hidden="true" /></span>
                <span><span className="block font-bold">{title}</span><span className="text-sm text-muted">{text}</span></span>
              </li>
            ))}
          </ul>
        </aside>
        <div className="mx-auto w-full min-w-0 max-w-md motion-safe:animate-[rise_.4s_ease-out]">{children}</div>
      </div>
    </div>
  )
}
