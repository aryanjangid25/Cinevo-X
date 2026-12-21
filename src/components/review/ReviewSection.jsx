import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { LoaderCircle, MessageSquareText, Pencil, Trash2 } from 'lucide-react'
import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import ErrorState from '../ui/ErrorState'
import Modal from '../ui/Modal'
import StarRating, { Stars } from './StarRating'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import useReviews from '../../hooks/useReviews'
import { api } from '../../lib/api'
import { timeAgo } from '../../lib/format'

const MAX_LENGTH = 2000

function ReviewForm({ initial, onSubmit, onCancel }) {
  const [rating, setRating] = useState(initial?.rating ?? 0)
  const [body, setBody] = useState(initial?.body ?? '')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})

  const submit = async (event) => {
    event.preventDefault()
    if (!rating) { setErrors({ rating: 'Choose a rating from 1 to 5 stars.' }); return }
    setBusy(true)
    setErrors({})
    try {
      await onSubmit({ rating, body: body.trim() })
      setBusy(false)
    } catch (err) {
      setErrors({ ...err.fieldErrors, form: Object.keys(err.fieldErrors ?? {}).length ? '' : err.message })
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <div>
        <StarRating value={rating} onChange={setRating} disabled={busy} />
        {errors.rating && <p role="alert" className="mt-1 text-sm text-ember">{errors.rating}</p>}
      </div>
      <div>
        <label htmlFor="review-body" className="sr-only">Your review (optional)</label>
        <textarea id="review-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={MAX_LENGTH} rows={4} disabled={busy}
          placeholder="What did you think? (optional)" aria-describedby="review-count"
          className="w-full resize-y rounded-xl border border-line bg-ink px-4 py-3 placeholder:text-muted" />
        <p id="review-count" className="mt-1 text-right text-xs text-muted">{body.length} / {MAX_LENGTH}</p>
        {errors.body && <p role="alert" className="text-sm text-ember">{errors.body}</p>}
      </div>
      {errors.form && <p role="alert" className="text-sm text-ember">{errors.form}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy}>{busy && <LoaderCircle size={18} className="animate-spin" />} {initial ? 'Save changes' : 'Post review'}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>}
      </div>
    </form>
  )
}

function Review({ review, children }) {
  const edited = Date.parse(review.updatedAt) - Date.parse(review.createdAt) > 60_000
  return (
    <li className="flex gap-3 rounded-2xl border border-line bg-surface p-4">
      <Avatar user={review.user ?? { name: '?' }} size="md" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="truncate font-bold">{review.user?.name ?? 'Former member'}</p>
          <Stars value={review.rating} />
          <time dateTime={review.createdAt} className="text-xs text-muted">{timeAgo(review.createdAt)}{edited && ' (edited)'}</time>
        </div>
        {review.body && <p className="mt-2 whitespace-pre-wrap break-words text-cream/90">{review.body}</p>}
        {children}
      </div>
    </li>
  )
}

export default function ReviewSection({ movie }) {
  const { user } = useAuth()
  const { notify } = useToast()
  const location = useLocation()
  const reviews = useReviews(movie.id, user?.id)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { summary, mine } = reviews
  const others = reviews.items.filter((r) => r.id !== mine?.id)

  const save = async (values) => {
    if (mine) await api(`/reviews/${mine.id}`, { method: 'PATCH', body: values })
    else await api('/reviews', { method: 'POST', body: { tmdbId: movie.id, ...values } })
    await reviews.refresh()
    setEditing(false)
    notify(mine ? 'Your review was updated.' : 'Thanks! Your review was posted.')
  }

  const remove = async () => {
    try {
      await api(`/reviews/${mine.id}`, { method: 'DELETE' })
      setConfirmDelete(false)
      await reviews.refresh()
      notify('Your review was deleted.')
    } catch (err) {
      setConfirmDelete(false)
      notify(err.message, { type: 'error' })
    }
  }

  return (
    <section aria-labelledby="reviews-heading" className="container-page mt-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 id="reviews-heading" className="text-xl font-extrabold sm:text-2xl">Reviews</h2>
        {summary.count > 0 && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Stars value={summary.average} size={18} label={`Average rating ${summary.average} out of 5`} />
            <span><span className="font-bold text-cream">{summary.average}</span> from {summary.count.toLocaleString()} {summary.count === 1 ? 'review' : 'reviews'}</span>
          </p>
        )}
      </div>

      <div className="mb-6 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        {!user ? (
          <p className="text-muted">
            <Link to="/login" state={{ from: `${location.pathname}${location.search}`, notice: 'Sign in to rate and review movies.' }} className="font-bold text-amber hover:underline">Sign in</Link>
            {' '}to rate this movie and write a review.
          </p>
        ) : reviews.loading ? (
          <div role="status" aria-label="Loading your review" className="h-24 animate-pulse rounded-xl bg-raised" />
        ) : mine && !editing ? (
          <div>
            <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted">Your review</h3>
            <ul><Review review={mine}>
              <div className="mt-3 flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}><Pencil size={15} /> Edit</Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 size={15} /> Delete</Button>
              </div>
            </Review></ul>
          </div>
        ) : (
          <div>
            <h3 className="mb-3 font-bold">{mine ? 'Edit your review' : 'Rate this movie'}</h3>
            <ReviewForm initial={mine} onSubmit={save} onCancel={mine ? () => setEditing(false) : undefined} />
          </div>
        )}
      </div>

      {reviews.error && !reviews.items.length ? <ErrorState compact error={reviews.error} title="Could not load reviews" onRetry={reviews.refresh} />
        : others.length > 0 ? (
          <>
            <ul className="space-y-3">{others.map((r) => <Review key={r.id} review={r} />)}</ul>
            {reviews.hasMore && (
              <div className="mt-4 text-center">
                <Button variant="secondary" onClick={() => reviews.loadMore().catch((e) => notify(e.message, { type: 'error' }))} disabled={reviews.loadingMore}>
                  {reviews.loadingMore && <LoaderCircle size={18} className="animate-spin" />} Show more reviews
                </Button>
              </div>
            )}
          </>
        ) : !reviews.loading && !mine && (
          <p className="flex items-center gap-2 text-muted"><MessageSquareText size={18} /> No reviews yet. Be the first to share what you thought.</p>
        )}

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete your review?">
        <p className="mb-5 text-muted">Your rating and text for “{movie.title}” will be removed. You can write a new one later.</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={remove}><Trash2 size={18} /> Delete review</Button>
          <Button variant="ghost" onClick={() => setConfirmDelete(false)}>Keep it</Button>
        </div>
      </Modal>
    </section>
  )
}
