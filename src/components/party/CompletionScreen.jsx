import Avatar from '../ui/Avatar'
import Button from '../ui/Button'
import Poster from '../movie/Poster'
import { panelClass } from './styles'
import { formatPartyDuration } from '../../lib/partyChat'

// Shows only what the room actually recorded: who was there once it started, and how long until it was ended.
export default function CompletionScreen({ room, heading, children }) {
  const { movie, attendees } = room
  const duration = formatPartyDuration(room.startedAt, room.endedAt)
  return (
    <section aria-label="Party summary" className={`${panelClass} flex flex-col items-center gap-4 bg-gradient-to-b from-raised to-surface text-center`}>
      {movie && <div className="aspect-[2/3] w-32 overflow-hidden rounded-xl"><Poster movie={movie} sizes="128px" /></div>}
      <div>
        <h2 className="text-2xl font-extrabold">{heading}</h2>
        <p className="mt-1 text-muted">{movie?.title ?? 'Movie removed'}{duration && ` · Party lasted ${duration.toLowerCase()}`}</p>
      </div>
      {attendees.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-muted">Who joined the party</h3>
          <ul className="mt-2 flex flex-wrap justify-center gap-2">
            {attendees.map((a) => (
              <li key={a.id} className="flex items-center gap-2 rounded-full bg-ink/60 py-1 pl-1 pr-3 text-sm"><Avatar user={a} size="sm" /> {a.name}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button to="/">Return to Cinevo-X</Button>
        {children}
      </div>
    </section>
  )
}
