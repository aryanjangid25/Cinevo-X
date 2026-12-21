import { ChevronLeft, ChevronRight } from 'lucide-react'
import Button from '../ui/Button'

// Previous / next for any paged admin list (`data` is the server's { page, totalPages, total } envelope).
export default function Pager({ data, onChange, noun = 'items' }) {
  if (!data || data.totalPages <= 1) return data ? <p className="mt-3 text-sm text-muted">{data.total} {noun}</p> : null
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3">
      <p className="text-sm text-muted">{data.total} {noun} · page {data.page} of {data.totalPages}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => onChange(data.page - 1)} disabled={data.page <= 1}><ChevronLeft size={16} /> Previous</Button>
        <Button size="sm" variant="secondary" onClick={() => onChange(data.page + 1)} disabled={data.page >= data.totalPages}>Next <ChevronRight size={16} /></Button>
      </div>
    </nav>
  )
}
