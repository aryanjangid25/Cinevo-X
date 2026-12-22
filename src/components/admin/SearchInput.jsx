import { Search } from 'lucide-react'
import { field } from './styles'

export default function SearchInput({ label, value, onChange }) {
  return (
    <div className="relative sm:col-span-2 lg:col-span-1">
      <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} className={`${field} pl-11`} />
    </div>
  )
}
