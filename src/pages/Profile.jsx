import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut, ShieldCheck } from 'lucide-react'
import Avatar, { AVATARS } from '../components/ui/Avatar'
import Button from '../components/ui/Button'
import FieldsForm from '../components/ui/FieldsForm'
import PageHeader from '../components/ui/PageHeader'
import { useAuth } from '../context/AuthContext'
import useDocumentTitle from '../hooks/useDocumentTitle'
import { PASSWORD_HINT, rules } from '../lib/validation'

const Section = ({ title, children }) => (
  <section className="rounded-3xl border border-line bg-surface p-6 sm:p-8">
    <h2 className="mb-5 text-xl font-extrabold">{title}</h2>
    {children}
  </section>
)

function AvatarPicker({ user, value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">Avatar</legend>
      <div className="flex flex-wrap gap-3">
        {Object.keys(AVATARS).map((preset) => (
          <label key={preset} className="cursor-pointer">
            <input type="radio" name="avatar" value={preset} checked={value === preset} onChange={() => onChange(preset)} className="peer sr-only" />
            <Avatar user={user} preset={preset} size="md" className="ring-offset-2 ring-offset-surface transition peer-checked:ring-2 peer-checked:ring-cream peer-focus-visible:outline-2 peer-focus-visible:outline-amber hover:scale-110" />
            <span className="sr-only">{preset}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const profileFields = [{ name: 'name', label: 'Name', autoComplete: 'name', validate: rules.name }]
const passwordFields = [
  { name: 'currentPassword', label: 'Current password', type: 'password', autoComplete: 'current-password', validate: rules.required('Current password') },
  { name: 'newPassword', label: 'New password', type: 'password', autoComplete: 'new-password', hint: PASSWORD_HINT, validate: rules.newPassword },
  { name: 'confirm', label: 'Confirm new password', type: 'password', autoComplete: 'new-password', validate: rules.confirm('newPassword') },
]

export default function Profile() {
  useDocumentTitle('Your profile')
  const { user, updateProfile, changePassword, logout } = useAuth()
  const navigate = useNavigate()
  const [avatar, setAvatar] = useState(user.avatar)
  const joined = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(user.createdAt))

  return (
    <div className="container-page max-w-3xl pt-24">
      <PageHeader title="Your profile" />
      <div className="space-y-6">
        <section className="flex flex-col items-center gap-5 rounded-3xl border border-line bg-surface p-6 text-center sm:flex-row sm:p-8 sm:text-left">
          <Avatar user={user} size="xl" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-2xl font-extrabold">{user.name}</h2>
            <p className="truncate text-muted">{user.email}</p>
            <p className="mt-2 flex flex-wrap items-center justify-center gap-2 text-sm text-muted sm:justify-start">
              Member since {joined}
              {user.role === 'admin' && <span className="inline-flex items-center gap-1 rounded-full bg-amber/15 px-2 py-0.5 text-xs font-bold text-amber"><ShieldCheck size={14} /> Admin</span>}
            </p>
          </div>
          <Button variant="secondary" onClick={async () => { await logout(); navigate('/') }}><LogOut size={18} /> Log out</Button>
        </section>

        <Section title="Edit profile">
          <FieldsForm fields={profileFields} initialValues={{ name: user.name }} submitLabel="Save changes"
            onSubmit={async ({ name }) => { await updateProfile({ name, avatar }); return 'Profile updated.' }}>
            <AvatarPicker user={user} value={avatar} onChange={setAvatar} />
          </FieldsForm>
        </Section>

        <Section title="Change password">
          <FieldsForm fields={passwordFields} submitLabel="Change password" resetOnSuccess
            onSubmit={({ currentPassword, newPassword }) => changePassword({ currentPassword, newPassword })} />
        </Section>
      </div>
    </div>
  )
}
