import { Link } from 'react-router-dom'
import FieldsForm from './FieldsForm'

// Centred card used by the login, signup and password-reset pages.
export default function AuthForm({ title, intro, fields, submitLabel, onSubmit, alt, children }) {
  return (
    <div className="container-page flex justify-center pb-4 pt-28">
      <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-6 sm:p-8">
        <h1 className="text-3xl font-extrabold">{title}</h1>
        {intro && <p className="mt-2 text-sm text-muted">{intro}</p>}
        <div className="mt-6">
          <FieldsForm fields={fields} submitLabel={submitLabel} onSubmit={onSubmit}>{children}</FieldsForm>
        </div>
        {alt && <p className="mt-6 text-center text-sm text-muted">{alt.text} <Link to={alt.to} className="font-bold text-amber hover:underline">{alt.label}</Link></p>}
      </div>
    </div>
  )
}
