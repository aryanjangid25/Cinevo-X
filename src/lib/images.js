// Builds TMDB image URLs from the image configuration (base URL + available sizes)
// served by our backend, instead of hardcoding sizes.
export const DEFAULT_IMAGE_CONFIG = {
  baseUrl: 'https://image.tmdb.org/t/p/',
  posterSizes: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'],
  backdropSizes: ['w300', 'w780', 'w1280', 'original'],
  profileSizes: ['w45', 'w185', 'h632', 'original'],
}

const KIND_SIZES = { poster: 'posterSizes', backdrop: 'backdropSizes', profile: 'profileSizes' }
const widthOf = (size) => (/^w\d+$/.test(size) ? Number(size.slice(1)) : null)

function sizesFor(config, kind) {
  const widths = (config[KIND_SIZES[kind]] ?? []).map((name) => ({ name, width: widthOf(name) })).filter((s) => s.width)
  return widths.sort((a, b) => a.width - b.width)
}

// Smallest configured width that is >= the wanted one (largest if none is).
function nearest(config, kind, width) {
  const available = sizesFor(config, kind)
  return available.find((s) => s.width >= width) ?? available.at(-1)
}

export function imageUrl(config, kind, path, width) {
  if (!path) return null
  const size = nearest(config, kind, width)
  return size ? `${config.baseUrl}${size.name}${path}` : `${config.baseUrl}original${path}`
}

export function imageSrcSet(config, kind, path, widths) {
  if (!path) return undefined
  const entries = new Map()
  for (const width of widths) {
    const size = nearest(config, kind, width)
    if (size) entries.set(size.width, `${config.baseUrl}${size.name}${path} ${size.width}w`)
  }
  return [...entries.values()].join(', ') || undefined
}
