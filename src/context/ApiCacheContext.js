import { createContext } from 'react'

// Opt-in memory for useApi: inside a provider, a screen visited before shows its last answer at once while the
// fresh one loads. The store lives only as long as the provider, so nothing outlives the admin area or a sign-out.
export default createContext(null)
