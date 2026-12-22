import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CircleAlert, CircleCheck, X } from 'lucide-react'

const ToastContext = createContext(null)
const DURATION_MS = 4500
const MAX_VISIBLE = 3

// Short confirmations and error messages ("Added to My List", "Could not save"). Announced to screen readers.
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timers = useRef(new Map())
  const nextId = useRef(0)

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setToasts((list) => list.filter((t) => t.id !== id))
  }, [])

  const notify = useCallback((message, { type = 'info' } = {}) => {
    const id = ++nextId.current
    setToasts((list) => [...list.slice(-(MAX_VISIBLE - 1)), { id, message, type }])
    timers.current.set(id, setTimeout(() => dismiss(id), type === 'error' ? DURATION_MS * 1.5 : DURATION_MS))
  }, [dismiss])

  useEffect(() => {
    const active = timers.current
    return () => active.forEach(clearTimeout)
  }, [])

  const value = useMemo(() => ({ notify }), [notify])

  return (
    <ToastContext value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => {
          const Icon = t.type === 'error' ? CircleAlert : CircleCheck
          return (
            <div key={t.id} role={t.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-line border-l-4 ${t.type === 'error' ? 'border-l-ember' : 'border-l-amber'} bg-raised px-4 py-3 text-sm shadow-2xl shadow-black/50`}>
              <Icon size={20} className={`mt-0.5 shrink-0 ${t.type === 'error' ? 'text-ember' : 'text-amber'}`} />
              <p className="min-w-0 flex-1 break-words">{t.message}</p>
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="-m-1 rounded-full p-1 text-muted hover:text-cream"><X size={16} /></button>
            </div>
          )
        })}
      </div>
    </ToastContext>
  )
}

// oxlint-disable-next-line react/only-export-components
export const useToast = () => useContext(ToastContext)
