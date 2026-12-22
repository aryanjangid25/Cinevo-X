import { useEffect, useRef } from 'react'

// A small pop-up list of radio choices (playback speed, subtitles). Closes on Escape or an outside click.
export default function PlayerMenu({ id, label, icon: Icon, buttonText, items, selected, onSelect, open, onToggle, onClose }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const outside = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', esc, true)
    ref.current?.querySelector('[aria-checked="true"]')?.focus()
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc, true) }
  }, [open, onClose])

  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={onToggle}
        className="inline-flex h-11 min-w-10 shrink-0 sm:min-w-11 items-center justify-center gap-1.5 rounded-full px-2 text-sm font-semibold sm:px-3 text-cream transition hover:bg-white/15 focus-visible:bg-white/15">
        <Icon size={20} aria-hidden="true" />
        {buttonText && <span className="tabular-nums">{buttonText}</span>}
      </button>
      {open && (
        <div id={id} role="menu" aria-label={label} className="absolute bottom-full right-0 z-20 mb-2 max-h-[min(15rem,calc(56.25cqw-4.5rem))] min-w-40 overflow-y-auto rounded-xl border border-line bg-surface/95 p-1 shadow-2xl backdrop-blur">
          {items.map((item) => (
            <button key={item.value} type="button" role="menuitemradio" aria-checked={item.value === selected}
              onClick={() => { onSelect(item.value); onClose() }}
              className={`flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-left text-sm transition hover:bg-white/10 focus-visible:bg-white/10 ${item.value === selected ? 'font-bold text-amber' : 'text-cream'}`}>
              {item.label}
              {item.value === selected && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
