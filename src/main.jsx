import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/manrope'
import './index.css'
import App from './App'
import Intro from './components/intro/Intro'

createRoot(document.getElementById('root')).render(<StrictMode><App /><Intro /></StrictMode>)
