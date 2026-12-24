import LoadMoreGrid from './LoadMoreGrid'

export default function SimilarMovies({ movie }) {
  return (
    <section aria-labelledby="similar-heading" className="container-page scroll-mt-24">
      <h2 id="similar-heading" tabIndex={-1} className="mb-4 scroll-mt-24 text-lg font-bold sm:text-2xl">Movies similar to {movie.title}</h2>
      <LoadMoreGrid path={`/movies/${movie.id}/similar`} params={{ explain: true }} watchButton
        errorTitle="Could not find similar movies" emptyText="We could not find similar movies for this title yet." />
    </section>
  )
}
