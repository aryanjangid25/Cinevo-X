import { RotateCw, TriangleAlert } from 'lucide-react'
import Button from './Button'

export default function ErrorState({ error, title = 'Something went wrong', onRetry, compact = false }) {
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line text-center ${compact ? 'px-4 py-8' : 'px-6 py-16'}`}>
      <TriangleAlert size={compact ? 26 : 36} className="text-ember" />
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="max-w-md text-sm text-muted">{error?.message ?? 'Please try again.'}</p>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry}><RotateCw size={16} /> Try again</Button>}
    </div>
  )
}
