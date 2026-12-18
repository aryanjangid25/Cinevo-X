import { Film } from 'lucide-react'
import EmptyState from '../components/ui/EmptyState'
import Button from '../components/ui/Button'
import useDocumentTitle from '../hooks/useDocumentTitle'

export default function NotFound() {
  useDocumentTitle('Not found')
  return (
    <div className="container-page pt-28">
      <EmptyState icon={Film} title="This scene is missing" as="h1">
        <p>The page you asked for does not exist.</p>
        <Button to="/">Back to home</Button>
      </EmptyState>
    </div>
  )
}
