// Attribution for licensed films. Web addresses in the text become links; everything else is shown as typed.
const URL_PART = /(https?:\/\/[^\s]*[^\s.,;:)\]"'])/

export default function MovieCredit({ text, className = '' }) {
  if (!text) return null
  return (
    <p className={`max-w-2xl break-words text-xs leading-relaxed text-muted ${className}`}>
      {/* split() with a capture group puts the addresses at the odd positions */}
      {text.split(URL_PART).map((part, i) => (i % 2
        ? <a key={i} href={part} target="_blank" rel="noreferrer" className="underline hover:text-amber">{part}</a>
        : part))}
    </p>
  )
}
