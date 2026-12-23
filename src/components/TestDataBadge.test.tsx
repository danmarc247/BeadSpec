import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { TestDataBadge } from './TestDataBadge'

afterEach(() => { vi.unstubAllEnvs() })

it('is visible only in test data mode', () => {
  expect(renderToStaticMarkup(<TestDataBadge />)).toBe('')
  vi.stubEnv('VITE_TEST_DATA', '1')
  expect(renderToStaticMarkup(<TestDataBadge />)).toContain('Test data')
})
