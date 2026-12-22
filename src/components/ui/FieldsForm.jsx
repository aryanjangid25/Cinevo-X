import { useRef, useState } from 'react'
import { Check, Circle, CircleAlert, CircleCheck, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import Button from './Button'

function Requirements({ id, items, value }) {
  return (
    <ul id={id} className="mt-2 grid gap-1 text-xs">
      {items.map(({ label, test }) => {
        const met = test(value)
        const Icon = met ? Check : Circle
        return (
          <li key={label} className={`flex items-center gap-2 transition-colors ${met ? 'text-amber' : 'text-muted'}`}>
            <Icon size={met ? 14 : 8} className={met ? '' : 'mx-[3px]'} aria-hidden="true" />
            {label}<span className="sr-only">{met ? ' (met)' : ' (not met yet)'}</span>
          </li>
        )
      })}
    </ul>
  )
}

function Field({ field, value, error, onChange }) {
  const { name, label, type = 'text', autoComplete, hint, requirements, icon: Icon, placeholder } = field
  const [show, setShow] = useState(false)
  const password = type === 'password'
  const describedBy = [error && `${name}-error`, hint && `${name}-hint`, requirements && `${name}-rules`].filter(Boolean).join(' ') || undefined
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-bold">{label}</label>
      <div className="group relative">
        {Icon && <Icon size={18} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted group-focus-within:text-amber" />}
        <input id={name} name={name} type={password && show ? 'text' : type} autoComplete={autoComplete} value={value} placeholder={placeholder}
          onChange={(e) => onChange(name, e.target.value)} aria-invalid={Boolean(error)} aria-describedby={describedBy}
          className={`h-12 w-full rounded-xl border bg-ink text-base transition-colors placeholder:text-muted/60 focus:border-amber ${Icon ? 'pl-11' : 'pl-4'} ${password ? 'pr-12' : 'pr-4'} ${error ? 'border-ember' : 'border-line hover:border-white/25'}`} />
        {password && (
          <button type="button" onClick={() => setShow(!show)} aria-label={`${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={show}
            className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-white/10 hover:text-cream">
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
      {hint && !error && <p id={`${name}-hint`} className="mt-1.5 text-xs text-muted">{hint}</p>}
      {error && <p id={`${name}-error`} className="mt-1.5 flex items-start gap-1.5 text-sm text-ember"><CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{error}</p>}
      {requirements && <Requirements id={`${name}-rules`} items={requirements} value={value} />}
    </div>
  )
}

// A validated form that talks to the server. `fields`: [{ name, label, type, autoComplete, placeholder, icon, hint,
// requirements, validate(value, all) }]. `onSubmit(values)` may return a success message, may return false to mean
// "not done, keep what was typed" (e.g. a confirmation was declined), and may throw an ApiError: its field errors are
// shown beside the matching inputs and anything else in the alert above the buttons.
export default function FieldsForm({ fields, initialValues = {}, submitLabel, busyLabel, onSubmit, onCancel, resetOnSuccess = false, children }) {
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
      if (message === false) return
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

  const failed = notice?.kind === 'error'
  const NoticeIcon = failed ? CircleAlert : CircleCheck

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-busy={busy} className="space-y-4">
      {fields.map((f) => <Field key={f.name} field={f} value={values[f.name]} error={errors[f.name]} onChange={change} />)}
      {children}
      <div role={failed ? 'alert' : 'status'} className="empty:hidden">
        {notice && (
          <p className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${failed ? 'border-ember/40 bg-ember/10 text-ember' : 'border-amber/40 bg-amber/10 text-amber'}`}>
            <NoticeIcon size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{notice.text}
          </p>
        )}
      </div>
      <div className={onCancel ? 'flex flex-col-reverse gap-3 sm:flex-row sm:justify-end' : ''}>
        {onCancel && <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>Cancel</Button>}
        <Button type="submit" size="lg" className={`${onCancel ? '' : 'w-full'} disabled:cursor-wait disabled:opacity-70`} disabled={busy}>
          {busy && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />} {busy && busyLabel ? busyLabel : submitLabel}
        </Button>
      </div>
    </form>
  )
}
