import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { MAX_FLOATING, mergeMessages } from '../lib/partyChat'

const FLOAT_MS = 3500

// The one Socket.IO connection of a room page: chat, reactions, presence and room changes. The synced player
// uses the same socket. `onChange` asks the page to reload the room; `onRemoved` fires when we are no longer in it.
export default function usePartySocket(roomId, enabled, { onChange, onRemoved }) {
  const [socket, setSocket] = useState(null)
  const [connected, setConnected] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [messages, setMessages] = useState([])
  const [presence, setPresence] = useState({})
  const [reactions, setReactions] = useState([])
  const handlers = useRef({ onChange, onRemoved })
  useEffect(() => { handlers.current = { onChange, onRemoved } })

  useEffect(() => {
    if (!enabled) return undefined
    const s = io(import.meta.env.VITE_API_URL || window.location.origin, { path: '/api/socket.io', withCredentials: true })
    const timers = new Set()
    const later = (fn, ms) => {
      const t = setTimeout(() => { timers.delete(t); fn() }, ms)
      timers.add(t)
    }
    const join = () => {
      if (!s.connected) return
      s.timeout(8000).emit('party:join', { roomId }, (failed, reply) => {
        if (failed || reply.limited) return later(join, 3000)
        if (reply.error) return undefined
        setMessages((old) => mergeMessages(old, reply.messages))
        setPresence(reply.presence)
        setLoaded(true)
        return undefined
      })
    }
    s.on('connect', () => { setConnected(true); join(); handlers.current.onChange() })
    s.on('disconnect', () => setConnected(false))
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
      timers.forEach(clearTimeout)
      s.removeAllListeners()
      s.disconnect()
      setSocket(null)
      setConnected(false)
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

  return { socket, connected, loaded, messages, presence, reactions, send, react }
}
