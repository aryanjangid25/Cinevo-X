const Block = ({ className = '' }) => <div className={`animate-pulse rounded-lg bg-raised ${className}`} />

export function MovieCardSkeleton() {
  return (
    <div className="min-w-0" aria-hidden="true">
      <Block className="aspect-[2/3] w-full" />
      <Block className="mt-2 h-4 w-3/4 rounded" />
      <Block className="mt-1.5 h-3 w-1/2 rounded" />
    </div>
  )
}

export function MovieGridSkeleton({ count = 12 }) {
  return (
    <div role="status" aria-label="Loading movies" className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {Array.from({ length: count }, (_, i) => <MovieCardSkeleton key={i} />)}
    </div>
  )
}

export function CarouselSkeleton({ count = 8 }) {
  return (
    <div role="status" aria-label="Loading movies" className="no-scrollbar -mx-1 flex gap-4 overflow-hidden px-1 py-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="w-[44%] shrink-0 sm:w-44 lg:w-48"><MovieCardSkeleton /></div>
      ))}
    </div>
  )
}

export function HeroSkeleton() {
  return (
    <section role="status" aria-label="Loading featured movies" className="bg-surface">
      <div className="container-page flex min-h-[34rem] flex-col justify-end gap-4 pb-10 pt-24 lg:min-h-[40rem]">
        <Block className="h-4 w-32 rounded" />
        <Block className="h-14 w-full max-w-lg" />
        <Block className="h-4 w-64 rounded" />
        <Block className="h-20 w-full max-w-xl" />
        <div className="flex gap-3"><Block className="h-12 w-36" /><Block className="h-12 w-36" /></div>
      </div>
    </section>
  )
}
