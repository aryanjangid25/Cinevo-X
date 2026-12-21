import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

// Native <dialog> gives focus trapping, Escape to close and focus return.
const WIDTHS = { md: 'w-[min(92vw,40rem)]', lg: 'w-[min(94vw,56rem)]' }

export default function Modal({ open, onClose, title, size = 'md', children }) {
  const ref = useRef(null)

  useEffect(() => {
    const dialog = ref.current
    if (!open) return
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = ''
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => e.target === ref.current && onClose()}
      className={`m-auto max-h-[92dvh] ${WIDTHS[size]} overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-cream backdrop:bg-black/70 backdrop:backdrop-blur-sm`}
    >
      {open && (
        <div className="p-5 sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="text-2xl font-extrabold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 hover:bg-white/10"><X size={20} /></button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}
