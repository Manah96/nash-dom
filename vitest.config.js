import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Автоматические проверки: npm test. Запускаются и перед каждой выкладкой (scripts/deploy.mjs).
process.env.TZ = 'Europe/Moscow'

export default defineConfig({
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.{js,jsx}'],
    environment: 'jsdom',
    setupFiles: ['tests/setup.js'],
    env: { VITE_LOCAL_ONLY: '1' }, // без облака; в sync.test.js облако подменено
    maxWorkers: '50%',
  },
})
