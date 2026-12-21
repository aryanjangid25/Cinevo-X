import TmdbImage from '../ui/TmdbImage'

// Choose a poster or backdrop from the images TMDB has for this film. `current` is always shown first so it can be kept.
export default function ImagePicker({ label, kind, current, options, loading, error, onPick }) {
  const list = [...(current ? [{ path: current }] : []), ...options.filter((o) => o.path !== current)]
  const widths = kind === 'poster' ? [185] : [300, 780]
  const box = kind === 'poster' ? 'aspect-[2/3] w-24 sm:w-28' : 'aspect-video w-40 sm:w-48'
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-bold">{label}</legend>
      {loading ? (
        <div className="flex gap-3" aria-busy="true" aria-label={`Loading ${label.toLowerCase()}`}>{[0, 1, 2].map((i) => <div key={i} className={`${box} shrink-0 animate-pulse rounded-lg bg-raised`} />)}</div>
      ) : (
        <>
          {error && <p className="mb-2 text-sm text-muted">TMDB’s image list could not be loaded, so only the current image is shown.</p>}
          {list.length === 0 ? <p className="text-sm text-muted">No images available.</p> : (
            <ul className="no-scrollbar flex gap-3 overflow-x-auto pb-2">
              {list.map((o) => (
                <li key={o.path} className="shrink-0">
                  <button type="button" onClick={() => onPick(o.path)} aria-pressed={o.path === current} aria-label={`${o.path === current ? 'Current' : 'Use this'} ${kind}`}
                    className={`block overflow-hidden rounded-lg border-2 transition ${box} ${o.path === current ? 'border-amber' : 'border-transparent hover:border-white/40'}`}>
                    <TmdbImage kind={kind} path={o.path} widths={widths} sizes="200px" alt="" fallback={<span className="grid h-full place-items-center bg-raised p-2 text-xs text-muted">Image unavailable</span>} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </fieldset>
  )
}
