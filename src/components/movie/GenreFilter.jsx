export default function GenreFilter({ genres, value, onChange }) {
  return (
    <div role="group" aria-label="Filter by genre" className="no-scrollbar flex gap-2 overflow-x-auto p-1 md:flex-wrap">
      {[{ id: '', name: 'All' }, ...genres].map((g) => {
        const active = value === String(g.id)
        return (
          <button key={g.id || 'all'} type="button" onClick={() => onChange(String(g.id))} aria-pressed={active}
            className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-bold transition-colors ${active ? 'border-amber bg-amber text-ink' : 'border-line bg-surface text-muted hover:text-cream'}`}>
            {g.name}
          </button>
        )
      })}
    </div>
  )
}
