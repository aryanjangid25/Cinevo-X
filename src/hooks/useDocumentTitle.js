import { useEffect } from 'react'

export default function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} | Cinevo-X` : 'Cinevo-X'
  }, [title])
}
