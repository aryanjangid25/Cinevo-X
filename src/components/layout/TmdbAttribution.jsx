// TMDB's terms require this notice, plus their logo, wherever their data is shown.
// Drop the official logo (https://www.themoviedb.org/about/logos-attribution) at
// public/tmdb-logo.svg; until then the text notice is shown on its own.
import { useState } from 'react'

export default function TmdbAttribution() {
  const [logoMissing, setLogoMissing] = useState(false)
  return (
    <div className="mt-4 flex max-w-sm items-center gap-3 text-xs text-muted">
      {!logoMissing && (
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="shrink-0">
          <img src="/tmdb-logo.svg" alt="TMDB" height="12" className="h-3 w-auto" onError={() => setLogoMissing(true)} />
        </a>
      )}
      <p>
        This product uses the <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="underline hover:text-amber">TMDB</a> API
        but is not endorsed or certified by TMDB.
      </p>
    </div>
  )
}
