// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { cleanUp, click, find, mockBackend, render, type } from './render'
import { SessionList } from './viewFiltersExample'

const SESSIONS = [
  { id: 's1', title: 'Fix login', agent: 'maya', running: true, startedAt: new Date().toISOString() },
  { id: 's2', title: 'Nightly audit', agent: null, running: false, startedAt: '2026-01-01T00:00:00Z' },
]

afterEach(cleanUp)

it('works as documented', async () => {
  mockBackend()
  await render(<SessionList sessions={[]} />)
  expect(document.body.textContent).toBe('No sessions yet')

  await render(<SessionList sessions={SESSIONS} />)
  await click(find('button', 'Agent'))
  await click(find('[role=checkbox]', 'No agent, 1'))
  expect(document.body.textContent).toContain('1 of 2 sessions')
  await type(find<HTMLInputElement>('input', 'Search sessions'), 'login')
  expect(document.body.textContent).toContain('Nothing matches these filters')
})

it('is the example in docs/developers/view-filters.md', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8').replace(/\r\n/g, '\n')
  const example = /```tsx\n([\s\S]*?)```/.exec(read('docs/developers/view-filters.md'))?.[1]
  expect(example).toBe(read('src/test/viewFiltersExample.tsx'))
})
