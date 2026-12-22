import { useSyncExternalStore } from 'react'

const subscribe = (onChange) => {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

// Whether the browser believes it has a network connection.
export default function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
}
