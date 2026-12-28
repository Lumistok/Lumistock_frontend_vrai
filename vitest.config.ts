import path from 'path'
import { defineConfig } from 'vitest/config'

// Tests unitaires (pnpm test). Les parcours complets restent dans tests/ (Playwright).
export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 20000,
  },
})
