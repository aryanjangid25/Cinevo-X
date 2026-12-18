import MovieCarousel from './MovieCarousel'
import useApi from '../../hooks/useApi'
import useInView from '../../hooks/useInView'

// A self-loading carousel. With `lazy`, the request only starts once the row is
// close to the viewport, so the homepage does not fire every request up front.
export default function MovieRow({ title, path, params, seeAllTo, lazy = false }) {
  const [ref, inView] = useInView()
  const { data, error, loading, retry } = useApi(path, params, { enabled: !lazy || inView })
  return (
    <div ref={ref}>
      <MovieCarousel title={title} movies={data?.results ?? []} loading={loading} error={error} onRetry={retry} seeAllTo={seeAllTo} />
    </div>
  )
}
