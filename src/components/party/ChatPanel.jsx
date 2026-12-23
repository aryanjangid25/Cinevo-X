import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, Loader2, Megaphone, MessageCircle, Send } from 'lucide-react'
import Avatar from '../ui/Avatar'
import { MAX_MESSAGE } from '../../lib/partyChat'

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
// crypto.randomUUID needs HTTPS; this also works on a LAN address.
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`

const Message = memo(function Message({ message: m, own }) {
  if (m.kind === 'system') {
    return <li className="px-2 text-center text-xs text-muted">{m.text} <span className="opacity-70">· {clock(m.at)}</span></li>
  }
  const announcement = m.kind === 'announcement'
  return (
    <li className={`flex gap-2 ${own && !announcement ? 'flex-row-reverse' : ''}`}>
      <Avatar user={{ name: m.name, avatar: m.avatar }} size="sm" />
      <div className={`min-w-0 max-w-[82%] rounded-2xl border px-3 py-2 text-sm ${announcement ? 'flex-1 max-w-none border-amber/60 bg-amber/10' : own ? 'border-amber/30 bg-amber/15' : 'border-line bg-raised'}`}>
        <p className="flex items-baseline gap-2 text-xs">
          {announcement && <span className="flex items-center gap-1 font-bold text-amber"><Megaphone size={12} aria-hidden="true" /> Host announcement</span>}
          <span className="truncate font-bold">{own ? 'You' : m.name}</span>
          <time dateTime={m.at} className="ml-auto shrink-0 text-muted">{clock(m.at)}</time>
        </p>
        {/* Plain text: React escapes it, so messages can never inject markup. */}
        <p className="mt-0.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.text}</p>
      </div>
    </li>
  )
})

export default function ChatPanel({ messages, loaded, joinError, connected, selfId, isHost, onSend }) {
  const [text, setText] = useState('')
  const [announce, setAnnounce] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [away, setAway] = useState(false)
  const list = useRef(null)
  const stick = useRef(true) // follow new messages unless the reader has scrolled up
  const draftId = useRef(null) // one id per draft, so a retry is not posted twice

  const toBottom = () => {
    const el = list.current
    el.scrollTop = el.scrollHeight
    stick.current = true
    setAway(false)
  }
  useLayoutEffect(() => {
    if (stick.current) list.current.scrollTop = list.current.scrollHeight
  }, [messages])
  // Coming back from the People tab or a hidden panel, or a keyboard opening, must keep the newest message in view.
  useEffect(() => {
    const el = list.current
    const observer = new ResizeObserver(() => { if (stick.current) el.scrollTop = el.scrollHeight })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const onScroll = () => {
    const el = list.current
    if (!el.clientHeight) return // hidden behind another tab
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    setAway(!stick.current)
  }

  const submit = async (e) => {
    e?.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    setError('')
    draftId.current ??= newId()
    try {
      await onSend(body, draftId.current, isHost && announce)
      setText((t) => (t.trim() === body ? '' : t)) // keep anything typed while it was sending
      setAnnounce(false)
      draftId.current = null
      toBottom()
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <ul ref={list} onScroll={onScroll} role="log" aria-label="Party chat" tabIndex={0} className="flex h-full flex-col gap-2 overflow-y-auto overscroll-contain p-3">
          {!messages.length && (
            <li className="m-auto flex flex-col items-center gap-2 text-center text-sm text-muted">
              <MessageCircle aria-hidden="true" />
              {loaded ? 'No messages yet. Say hello to the party.' : joinError || 'Loading chat…'}
            </li>
          )}
          {messages.map((m) => <Message key={m.id} message={m} own={m.userId === selfId} />)}
        </ul>
        {away && (
          <button type="button" onClick={toBottom} className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-amber px-3 py-1.5 text-xs font-bold text-ink shadow-lg">
            <ArrowDown size={14} aria-hidden="true" /> Latest
          </button>
        )}
      </div>

      <form onSubmit={submit} className="border-t border-line p-3">
        {!connected && <p role="status" className="mb-2 text-xs text-muted">Reconnecting to chat…</p>}
        {connected && joinError && <p role="status" className="mb-2 text-xs text-ember">Chat is not up to date: {joinError}</p>}
        {error && <p role="alert" className="mb-2 text-xs text-ember">Not sent: {error}</p>}
        <div className="flex items-end gap-2">
          {/* 16px on phones, so iOS does not zoom the page on focus */}
          <textarea value={text} rows={2} maxLength={MAX_MESSAGE} aria-label="Message" placeholder="Message the party"
            onChange={(e) => { setText(e.target.value); setError(''); draftId.current = null }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e) }}
            className="min-h-11 min-w-0 flex-1 resize-none rounded-lg border border-line bg-raised px-3 py-2 text-base sm:text-sm" />
          <button type="submit" aria-label="Send message" disabled={!text.trim() || sending || !connected}
            className="grid size-11 shrink-0 place-items-center rounded-lg bg-amber text-ink transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {sending ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Send size={18} aria-hidden="true" />}
          </button>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
          {isHost ? (
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} className="accent-amber" /> Announcement</label>
          ) : <span>Shift+Enter for a new line</span>}
          {text.length > MAX_MESSAGE - 100 && <span>{text.length}/{MAX_MESSAGE}</span>}
        </div>
      </form>
    </div>
  )
}
