import { useRef, useState } from 'react'
import { Eye, EyeOff, LoaderCircle } from 'lucide-react'
import Button from './Button'

function Field({ field, value, error, onChange }) {
  const { name, label, type = 'text', autoComplete, hint } = field
  const [show, setShow] = useState(false)
  const password = type === 'password'
  const describedBy = [error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(' ') || undefined
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-bold">{label}</label>
      <div className="relative">
        <input id={name} name={name} type={password && show ? 'text' : type} autoComplete={autoComplete} value={value}
          onChange={(e) => onChange(name, e.target.value)} aria-invalid={Boolean(error)} aria-describedby={describedBy}
          className={`h-12 w-full rounded-xl border bg-ink px-4 ${password ? 'pr-12' : ''} ${error ? 'border-ember' : 'border-line'}`} />
        {password && (
          <button type="button" onClick={() => setShow(!show)} aria-label={`${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-2 text-muted hover:text-cream">
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
      {hint && !error && <p id={`${name}-hint`} className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p id={`${name}-error`} className="mt-1 text-sm text-ember">{error}</p>}
    </div>
  )
}

// A validated form that talks to the server. `fields`: [{ name, label, type, autoComplete, hint, validate(value, all) }].
// `onSubmit(values)` may return a success message and may throw an ApiError: its field errors are shown
// beside the matching inputs and anything else in the alert above the button.
export default function FieldsForm({ fields, initialValues = {}, submitLabel, onSubmit, resetOnSuccess = false, children }) {
  const blank = () => Object.fromEntries(fields.map((f) => [f.name, initialValues[f.name] ?? '']))
  const [values, setValues] = useState(blank)
  const [errors, setErrors] = useState({})
  const [notice, setNotice] = useState(null) // { kind: 'error' | 'success', text }
  const [busy, setBusy] = useState(false)
  const formRef = useRef(null)

  const change = (name, value) => {
    setValues((v) => ({ ...v, [name]: value }))
    setErrors((e) => (e[name] ? { ...e, [name]: '' } : e))
    setNotice(null)
  }

  const focusFirst = (found) => {
    const first = fields.find((f) => found[f.name])
    if (first) formRef.current?.elements[first.name]?.focus()
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const found = Object.fromEntries(fields.map((f) => [f.name, f.validate?.(values[f.name], values) ?? '']).filter(([, msg]) => msg))
    setErrors(found)
    setNotice(null)
    if (Object.keys(found).length) return focusFirst(found)

    setBusy(true)
    try {
      const message = await onSubmit(values)
      if (message) setNotice({ kind: 'success', text: message })
      if (resetOnSuccess) setValues(blank())
    } catch (err) {
      const serverFields = err.fieldErrors ?? {}
      const mine = Object.fromEntries(Object.entries(serverFields).filter(([k]) => fields.some((f) => f.name === k)))
      const other = Object.entries(serverFields).filter(([k]) => !mine[k]).map(([, m]) => m)
      setErrors(mine)
      focusFirst(mine)
      if (!Object.keys(mine).length || other.length) setNotice({ kind: 'error', text: other[0] ?? err.message ?? 'Something went wrong. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-4">
      {fields.map((f) => <Field key={f.name} field={f} value={values[f.name]} error={errors[f.name]} onChange={change} />)}
      {children}
      <p role={notice?.kind === 'error' ? 'alert' : 'status'} className={`text-sm empty:hidden ${notice?.kind === 'error' ? 'text-ember' : 'text-amber'}`}>{notice?.text}</p>
      <Button type="submit" size="lg" className="w-full" disabled={busy} aria-busy={busy}>
        {busy && <LoaderCircle size={18} className="animate-spin" />} {submitLabel}
      </Button>
    </form>
  )
}
