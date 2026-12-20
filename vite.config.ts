import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Lokale Entwicklung: API-Aufrufe an den Node-Server weiterreichen.
  server: { proxy: { '/api': 'http://localhost:3000' } },
})
