export default function EmptyState({ icon: Icon, title, as: Heading = 'h2', children }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-line px-6 py-16 text-center">
      <Icon size={36} className="text-amber" />
      <Heading className="text-xl font-bold">{title}</Heading>
      <div className="flex max-w-md flex-col items-center gap-4 text-muted">{children}</div>
    </div>
  )
}
