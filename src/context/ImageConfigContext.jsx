import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { api, isAbort } from '../lib/api'
import { DEFAULT_IMAGE_CONFIG, imageSrcSet, imageUrl } from '../lib/images'

const ImageConfigContext = createContext(null)

// Fetches TMDB's image configuration once. Until it arrives (or if it fails) the
// documented defaults are used, so posters never wait on the request.
export function ImageConfigProvider({ children }) {
  const [config, setConfig] = useState(DEFAULT_IMAGE_CONFIG)

  useEffect(() => {
    const controller = new AbortController()
    api('/movies/config', { signal: controller.signal })
      .then((remote) => remote.baseUrl && setConfig({ ...DEFAULT_IMAGE_CONFIG, ...remote }))
      .catch((err) => { if (!isAbort(err)) console.warn('Using default TMDB image configuration:', err.message) })
    return () => controller.abort()
  }, [])

  const value = useMemo(() => ({
    url: (kind, path, width) => imageUrl(config, kind, path, width),
    srcSet: (kind, path, widths) => imageSrcSet(config, kind, path, widths),
  }), [config])

  return <ImageConfigContext value={value}>{children}</ImageConfigContext>
}

// oxlint-disable-next-line react/only-export-components
export const useImages = () => useContext(ImageConfigContext)
