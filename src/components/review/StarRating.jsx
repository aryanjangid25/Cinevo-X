import { useState } from 'react'
import { Star } from 'lucide-react'

const STARS = [1, 2, 3, 4, 5]

// Read-only stars (`value` may be an average such as 4.3; it is shown rounded to the nearest star).
export function Stars({ value, size = 16, label }) {
  const filled = Math.round(value ?? 0)
  return (
    <span role="img" aria-label={label ?? `${filled} out of 5 stars`} className="inline-flex gap-0.5 text-amber">
      {STARS.map((i) => <Star key={i} size={size} fill={i <= filled ? 'currentColor' : 'none'} className={i <= filled ? '' : 'text-muted/60'} />)}
    </span>
  )
}

// Input: five radio buttons, so it works with keyboard (arrow keys), touch and screen readers.
export default function StarRating({ value, onChange, name = 'rating', disabled = false }) {
  const [hover, setHover] = useState(0)
  const shown = hover || value || 0
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="sr-only">Your rating, from 1 to 5 stars</legend>
      <div className="flex gap-1" onMouseLeave={() => setHover(0)}>
        {STARS.map((i) => (
          <label key={i} onMouseEnter={() => setHover(i)} className="cursor-pointer rounded-md p-0.5 has-focus-visible:outline-2 has-focus-visible:outline-amber">
            <input type="radio" name={name} value={i} checked={value === i} onChange={() => onChange(i)} className="sr-only" />
            <Star size={30} aria-hidden="true" fill={i <= shown ? 'currentColor' : 'none'} className={`transition ${i <= shown ? 'text-amber' : 'text-muted'}`} />
            <span className="sr-only">{i} {i === 1 ? 'star' : 'stars'}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
