import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/mocks/manual-ticks.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
  resolve: {
    alias: {
      // Mock Cloudflare-specific imports
      'cloudflare:workers': resolve(__dirname, 'src/mocks/cloudflare-workers.ts'),
    },
  },
})
