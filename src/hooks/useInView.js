import { useEffect, useState } from 'react'

// Returns [ref, inView]. With `once`, stays true after the first time it is seen
// (used to lazy-load homepage rows as they approach the viewport).
export default function useInView({ rootMargin = '300px', once = true } = {}) {
  const [node, setNode] = useState(null)
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    if (!node || typeof IntersectionObserver === 'undefined') return undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setInView(true)
        if (once) observer.disconnect()
      } else if (!once) setInView(false)
    }, { rootMargin })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, rootMargin, once])

  return [setNode, inView]
}
