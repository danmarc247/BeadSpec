// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { SettingsProvider } from '../../../contexts/SettingsContext'
import { DEFAULT_SETTINGS } from '../../../stores/settingsStore'
import { cleanUp, find, mockBackend, render, type, wait } from '../../../test/render'
import { BinaryPathsPage } from './BinaryPathsPage'

/** What the backend was asked, as `tool path`. */
let asked: string[]

beforeEach(() => { asked = [] })
afterEach(cleanUp)

async function open(bd = '') {
  mockBackend({
    stored: { settings: { ...DEFAULT_SETTINGS, binaryPaths: { ...DEFAULT_SETTINGS.binaryPaths, bd } } },
    handlers: {
      validate_binary_path: ({ tool, path }) => {
        asked.push(`${tool} ${path}`)
        if (path !== '/usr/local/bin/bd') throw 'There is no file at this path.'
        return null
      },
    },
  })
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <SettingsProvider><BinaryPathsPage /></SettingsProvider>
    </QueryClientProvider>,
  )
  await wait()
}

/** React renders at the end of each wait: first the text that has settled, then the answer. */
const stopTyping = async () => { await wait(450); await wait(20) }
const field = (name: string) => find<HTMLInputElement>('input', name)
const alerts = () => [...document.querySelectorAll('[role=alert]')]

it('checks a path a moment after typing stops, and shows what is wrong at the field', async () => {
  await open()
  for (const text of ['/usr', '/usr/local', '/usr/local/bin/bb']) await type(field('bd'), text)
  expect(asked).toEqual([])
  expect(alerts()).toEqual([])

  await stopTyping()
  expect(asked).toEqual(['bd /usr/local/bin/bb'])
  const [alert] = alerts()
  expect(alert.textContent).toBe('There is no file at this path.')
  expect(field('bd').getAttribute('aria-describedby')).toBe(alert.id)
  expect(field('bd').getAttribute('aria-invalid')).toBe('true')
  expect(field('openspec').getAttribute('aria-describedby')).toBeNull()

  // The old message does not belong to the new text.
  await type(field('bd'), '/usr/local/bin/bd')
  expect(alerts()).toEqual([])
  await stopTyping()
  expect(asked).toEqual(['bd /usr/local/bin/bb', 'bd /usr/local/bin/bd'])
  expect(alerts()).toEqual([])
  expect(field('bd').getAttribute('aria-invalid')).toBeNull()
})

it('says nothing about empty fields', async () => {
  await open()
  await type(field('ruflo'), '/x')
  await type(field('ruflo'), '  ')
  await stopTyping()
  expect(asked).toEqual([])
  expect(alerts()).toEqual([])
})

it('shows that a path from before does not work any more', async () => {
  await open('/gone/bd')
  await stopTyping()
  expect(alerts().map(alert => alert.textContent)).toEqual(['There is no file at this path.'])
})
