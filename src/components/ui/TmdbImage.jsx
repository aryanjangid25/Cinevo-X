import { useState } from 'react'
import { useImages } from '../../context/ImageConfigContext'

function Image({ kind, path, widths, sizes, alt, className = '', fallback, priority = false }) {
  const images = useImages()
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  if (!path || failed) return fallback ?? null
  const largest = Math.max(...widths)
  return (
    <img
      src={images.url(kind, path, largest)}
      srcSet={images.srcSet(kind, path, widths)}
      sizes={sizes}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => setFailed(true)}
      className={`h-full w-full object-cover ${loaded ? '' : 'animate-pulse bg-raised text-transparent'} ${className}`}
    />
  )
}

// key={path} resets the "failed" state when the image changes.
export default function TmdbImage(props) {
  return <Image key={props.path} {...props} />
}
