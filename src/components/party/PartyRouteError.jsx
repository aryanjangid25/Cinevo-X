import { useEffect } from 'react'
import { useRouteError } from 'react-router-dom'
import Button from '../ui/Button'

// A crash or a failed page download must not show a stack trace.
export default function PartyRouteError() {
  const error = useRouteError()
  useEffect(() => { console.error(error) }, [error])
  return (
    <div role="alert" className="container-page pt-28 text-center">
      <h1 className="text-2xl font-extrabold">Watch Party hit a problem</h1>
      <p className="mt-2 text-muted">Reload the page to rejoin. Your place in the room is kept.</p>
      <Button className="mt-4" onClick={() => window.location.reload()}>Reload</Button>
    </div>
  )
}
