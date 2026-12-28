import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // Jamais l'API réelle pendant les tests : tous les fetch sont simulés.
    env: { VITE_API_BASE_URL: 'http://api.test' },
    restoreMocks: true,
    unstubGlobals: true,
  },
})
