import { defineConfig } from 'vitest/config'
import { findProgram } from './scripts/test-data/tools.ts'

if (!findProgram('bd')) {
  const message = 'bd is not on the PATH. See docs/developers/tracker-mocks.md.'
  if (process.env.CI) throw new Error(message)
  console.warn(`Tests with the real bd are skipped: ${message}`)
}

// Tests that run real programs. `bun run test:unit` leaves them out.
export default defineConfig({
  test: {
    include: ['scripts/**/*.integration.ts'],
    // Each test starts bd many times, so test files run one after the other.
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
})
