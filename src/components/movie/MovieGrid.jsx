import { GRID_CLASS } from '../../lib/movies'
import MovieCard from './MovieCard'

export default function MovieGrid({ movies, onRemove, removeLabel }) {
  return (
    <div className={GRID_CLASS}>
      {movies.map((m) => <MovieCard key={m.id} movie={m} onRemove={onRemove} removeLabel={removeLabel} />)}
    </div>
  )
}
