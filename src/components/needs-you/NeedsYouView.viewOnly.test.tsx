// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import type { NeedsYouItem } from '../../bindings'
import * as transport from '../../lib/ipcTransport'
import { PROJECT, closeApp, find, renderApp, text, type Handlers } from '../../test/app'

vi.mock('../../lib/ipcTransport', { spy: true })
afterEach(async () => {
  await closeApp()
  vi.mocked(transport.isWebCompanionBrowser).mockReset()
})

const issue = (id: string, fields: Partial<NeedsYouItem>): NeedsYouItem => ({
  kind: 'question', id, title: `Title of ${id}`, issue_type: 'task', status: 'open', assignee: null, priority: 2, due_at: null,
  since: '2026-12-01T00:00:00Z', holds: 0, text: 'What should happen?', reason: null, circle: [], finished_children: 0, ...fields,
})
const listing = (...items: NeedsYouItem[]): Handlers => ({
  get_needs_you: () => ({ items, put_off: [{ id: 'h-9', title: 'Later', until: null }], waiting_total: 0, revision: 1 }),
})
const VIEW_ONLY = { projectPermissions: { [PROJECT]: 'view_only' } }
const buttons = () => [...document.querySelectorAll('article footer button')].map(button => button.textContent)

it('shows a question without a way to answer it in a View only project', async () => {
  const item = issue('h-1', { text: 'Which rule?\n\n## Options\n\n- **Fixed**: simple\n- **Free**: more work' })
  await renderApp({ hash: { view: 'needs-you' }, settings: VIEW_ONLY, handlers: listing(item) })
  expect(text()).toContain('Which rule?')
  expect(text()).toContain('more work')
  expect(document.querySelector('article textarea')).toBeNull()
  expect(document.querySelector('article fieldset')?.hasAttribute('disabled')).toBe(true)
  expect(buttons()).toEqual([])
  expect(document.querySelector('article footer')?.textContent).toContain('View only')
})

it.each([['quiet', []], ['finished', ['Leave it for now']]] as const)('keeps only what changes the list itself for %s work', async (kind, expected) => {
  await renderApp({ hash: { view: 'needs-you' }, settings: VIEW_ONLY, handlers: listing(issue('h-1', { kind })) })
  expect(document.querySelector('article textarea')).toBeNull()
  expect(buttons()).toEqual(expected)
})

it('asks only for what the browser can read, and says what is left out', async () => {
  vi.mocked(transport.isWebCompanionBrowser).mockReturnValue(true)
  const app = await renderApp({ hash: { view: 'needs-you' }, handlers: listing(issue('h-1', {})) })
  expect(find('article h2', 'Title of h-1')).toBeTruthy()
  expect(app.calls.filter(call => call.command === 'bd_orphans' || call.command === 'get_city_needs')).toEqual([])
  expect(text()).not.toContain('could not be loaded')
  expect(text()).toContain('Not checked in the browser: issues mentioned in commits')
})
