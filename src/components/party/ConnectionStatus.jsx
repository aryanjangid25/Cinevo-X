import Button from '../ui/Button'

const TEXT = {
  connected: ['Connected', 'bg-emerald-400'],
  connecting: ['Connecting…', 'bg-amber'],
  reconnecting: ['Reconnecting…', 'bg-amber'],
  lost: ['Connection lost. Check your internet; we keep trying.', 'bg-ember'],
}

export default function ConnectionStatus({ status, onRetry }) {
  const [label, dot] = TEXT[status] ?? TEXT.connecting
  return (
    <div role="status" className="flex min-h-9 flex-wrap items-center gap-2 text-sm text-muted">
      <span aria-hidden="true" className={`size-2.5 rounded-full ${dot}`} />
      {label}
      {status === 'lost' && <Button variant="secondary" size="sm" onClick={onRetry}>Retry now</Button>}
    </div>
  )
}
