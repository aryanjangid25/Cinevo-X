export default function FilterSelect({ label, value, onChange, children }) {
  return (
    <label className="min-w-0 text-sm text-muted">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-line bg-surface px-3 text-cream">{children}</select>
    </label>
  )
}
