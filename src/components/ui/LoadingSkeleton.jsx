const Block = ({ className }) => <div className={`animate-pulse rounded-xl bg-raised ${className}`} />

export default function LoadingSkeleton({ count = 6 }) {
  return (
    <div role="status" aria-label="Loading" className="container-page space-y-6 pt-24">
      <Block className="h-64 w-full sm:h-80" />
      <Block className="h-7 w-48" />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
        {Array.from({ length: count }, (_, i) => <Block key={i} className="aspect-[2/3]" />)}
      </div>
    </div>
  )
}
