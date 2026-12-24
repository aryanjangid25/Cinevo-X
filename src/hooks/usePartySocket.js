import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { MAX_FLOATING, mergeMessages } from '../lib/partyChat'

const FLOAT_MS = 3500
const LOST_AFTER_MS = 20_000

// The one Socket.IO connection of a room page: chat, reactions, presence and room changes. The synced player
// uses the same socket. `onChange` asks the page to reload the room; `onRemoved` fires when we are no longer in it.
export default function usePartySocket(roomId, enabled, { onChange, onRemoved }) {
  const [socket, setSocket] = useState(null)
  // connecting | connected | reconnecting | lost | signed-out
  const [status, setStatus] = useState('connecting')
  const [joinError, setJoinError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [messages, setMessages] = useState([])
  const [presence, setPresence] = useState({})
  const [reactions, setReactions] = useState([])
  const handlers = useRef({ onChange, onRemoved })
  useEffect(() => { handlers.current = { onChange, onRemoved } })

  useEffect(() => {
    if (!enabled) return undefined
    const s = io(import.meta.env.VITE_API_URL || window.location.origin, { path: '/api/socket.io', addTrailingSlash: false, withCredentials: true })
    const timers = new Set()
    const later = (fn, ms) => {
      const t = setTimeout(() => { timers.delete(t); fn() }, ms)
      timers.add(t)
      return t
    }
    let attempts = 0
    let lostTimer = null
    let signedOut = false
    const down = () => {
      if (signedOut) return
      setStatus((old) => (old === 'lost' ? old : old === 'connecting' ? old : 'reconnecting'))
      lostTimer ??= later(() => setStatus('lost'), LOST_AFTER_MS)
    }
    const signOut = () => { signedOut = true; setStatus('signed-out'); s.disconnect() }
    // socket.io gives up by itself when the server refuses a connection or closes it, so those are retried here.
    const retrySoon = () => later(() => { if (!signedOut && !s.active) s.connect() }, Math.min(15_000, 1000 * 2 ** attempts++) + Math.random() * 500)
    const join = () => {
      if (!s.connected) return
      s.timeout(8000).emit('party:join', { roomId }, (failed, reply) => {
        if (failed || reply.limited) return later(join, 3000)
        if (reply.code === 'unauthorized') return signOut()
        if (reply.error) {
          setJoinError(reply.error)
          if (reply.error === 'Room not available.') return handlers.current.onChange()
          return later(join, 5000)
        }
        setJoinError('')
        setMessages((old) => mergeMessages(old, reply.messages))
        setPresence(reply.presence)
        setLoaded(true)
        return undefined
      })
    }
    s.on('connect', () => {
      attempts = 0
      clearTimeout(lostTimer)
      lostTimer = null
      setStatus('connected')
      join()
      handlers.current.onChange()
    })
    s.on('disconnect', (reason) => {
      down()
      if (reason === 'io server disconnect') retrySoon()
    })
    s.on('connect_error', (err) => {
      if (err.message === 'unauthorized') return signOut()
      down()
      lostTimer ??= later(() => setStatus('lost'), LOST_AFTER_MS)
      if (!s.active) retrySoon()
      return undefined
    })
    s.on('session:expired', signOut)
    const offline = () => { if (!signedOut) setStatus('lost') }
    const online = () => { if (!signedOut && !s.connected) { setStatus('reconnecting'); s.disconnect().connect() } }
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    s.on('chat:message', (e) => { if (e.roomId === roomId) setMessages((old) => mergeMessages(old, [e.message])) })
    s.on('participant:presence', (e) => { if (e.roomId === roomId) setPresence(e.presence) })
    s.on('reaction:received', (e) => {
      if (e.roomId !== roomId) return
      setReactions((old) => [...old, e].slice(-MAX_FLOATING))
      later(() => setReactions((old) => old.filter((r) => r.id !== e.id)), FLOAT_MS)
    })
    for (const name of ['participant:joined', 'participant:left', 'participant:updated', 'host:changed']) s.on(name, () => handlers.current.onChange())
    s.on('party:removed', (e) => { if (e.roomId === roomId) handlers.current.onRemoved(e.reason) })
    setSocket(s)
    return () => {
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
      timers.forEach(clearTimeout)
      s.removeAllListeners()
      s.disconnect()
      setSocket(null)
      setStatus('connecting')
      setReactions([])
    }
  }, [roomId, enabled])

  // Resolves on success, rejects with a message the viewer can read.
  const ask = useCallback((event, payload) => new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(new Error('Not connected. Try again in a moment.'))
    return socket.timeout(8000).emit(event, { roomId, ...payload }, (failed, reply) => {
      if (failed || reply.error) reject(new Error(reply?.error ?? 'No answer from the server. Try again.'))
      else resolve(reply)
    })
  }), [socket, roomId])

  const send = useCallback(async (text, clientId, announcement) => {
    const { message } = await ask('chat:send', { text, clientId, announcement })
    setMessages((old) => mergeMessages(old, [message]))
  }, [ask])
  const react = useCallback((reaction) => ask('reaction:send', { reaction }), [ask])

  const retry = useCallback(() => {
    if (!socket) return
    setStatus('reconnecting')
    socket.disconnect().connect()
  }, [socket])

  return { socket, status, connected: status === 'connected', joinError, loaded, messages, presence, reactions, send, react, retry }
}
