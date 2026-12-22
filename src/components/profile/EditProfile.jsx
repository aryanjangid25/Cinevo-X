import { useState } from 'react'
import { Pencil, UserRound } from 'lucide-react'
import Panel from './Panel'
import FavouriteGenres from './FavouriteGenres'
import Avatar, { AVATARS } from '../ui/Avatar'
import Button from '../ui/Button'
import FieldsForm from '../ui/FieldsForm'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { rules } from '../../lib/validation'

const fields = [{ name: 'name', label: 'Full name', autoComplete: 'name', icon: UserRound, validate: rules.name }]

function AvatarPicker({ user, value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-bold">Avatar colour</legend>
      <div className="flex flex-wrap gap-3">
        {Object.keys(AVATARS).map((preset) => (
          <label key={preset} className="cursor-pointer" title={preset}>
            <input type="radio" name="avatar" value={preset} checked={value === preset} onChange={() => onChange(preset)} className="peer sr-only" />
            <Avatar user={user} preset={preset} size="md" className="ring-offset-2 ring-offset-surface transition hover:scale-110 peer-checked:ring-2 peer-checked:ring-cream peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-amber" />
            <span className="sr-only">{preset}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// Mounted only while editing, so Cancel throws away everything that was typed or picked.
function Editor({ onDone }) {
  const { user, updateProfile } = useAuth()
  const { notify } = useToast()
  const [avatar, setAvatar] = useState(user.avatar)
  return (
    <FieldsForm fields={fields} initialValues={{ name: user.name }} submitLabel="Save changes" busyLabel="Saving…" onCancel={onDone}
      onSubmit={async ({ name }) => {
        await updateProfile({ name, avatar })
        notify('Profile updated.')
        onDone()
      }}>
      <AvatarPicker user={user} value={avatar} onChange={setAvatar} />
    </FieldsForm>
  )
}

export default function EditProfile() {
  const { user } = useAuth()
  const [editing, setEditing] = useState(false)
  return (
    <>
      <Panel title="Personal information" description="Your name and avatar appear on your reviews."
        action={!editing && <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><Pencil size={15} aria-hidden="true" /> Edit</Button>}>
        {editing ? <Editor onDone={() => setEditing(false)} /> : (
          <div className="flex items-center gap-4">
            <Avatar user={user} size="xl" />
            <dl className="min-w-0 space-y-3">
              <div><dt className="text-xs text-muted">Full name</dt><dd className="break-words font-bold">{user.name}</dd></div>
              <div><dt className="text-xs text-muted">Email (cannot be changed)</dt><dd className="break-all font-bold">{user.email}</dd></div>
            </dl>
          </div>
        )}
      </Panel>
      <FavouriteGenres />
    </>
  )
}
