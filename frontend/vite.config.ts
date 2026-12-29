import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In dev, Vite serves the app and forwards /api to the FastAPI server,
// so cookies stay same-origin just like in production.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
})
