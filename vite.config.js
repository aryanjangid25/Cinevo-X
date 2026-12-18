import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// In development the browser calls /api on the Vite server, which forwards to the
// Express backend (server/). In production set VITE_API_URL to the deployed API.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': process.env.API_PROXY_TARGET || 'http://localhost:5000' } },
})
