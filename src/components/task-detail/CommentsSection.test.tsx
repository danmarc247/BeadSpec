// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useTextDrafts } from '../../stores/textDrafts'
import { button, cleanupApps, click, mockCommands, renderApp, settle, textarea, type } from '../../test/renderApp'
import { CommentsSection } from './CommentsSection'

beforeEach(() => {
  localStorage.clear()
  useTextDrafts.setState({ drafts: {} })
})
afterEach(cleanupApps)

const SOURCE = '- keep the dash\n- and **the stars**\n\n`Vec<String>`'

it('sends a comment exactly as typed', async () => {
  const calls = mockCommands({ get_task_history: () => [], add_comment: () => ({ output: '' }) })
  await renderApp(<CommentsSection taskId="demo-app-19c" project="/repo" />)
  await type(textarea(), SOURCE)
  await click(button('Send'))
  expect(calls.find(call => call.command === 'add_comment')?.args.body).toBe(SOURCE)
  expect(textarea().value).toBe('')
})

it('keeps the text when sending fails and when the tab is closed', async () => {
  mockCommands({ get_task_history: () => [], add_comment: () => { throw 'database is locked' } })
  const app = await renderApp(<CommentsSection taskId="demo-app-19c" project="/repo" />)
  await type(textarea(), SOURCE)
  await click(button('Send'))
  expect(textarea().value).toBe(SOURCE)

  await app.unmount()
  await renderApp(<CommentsSection taskId="demo-app-19c" project="/repo" />)
  await settle()
  expect(textarea().value).toBe(SOURCE)
})

it('does not call comments that could not be read missing', async () => {
  mockCommands({ get_task_history: () => { throw 'bd command failed: database is locked' } })
  const app = await renderApp(<CommentsSection taskId="demo-app-19c" project="/repo" />)
  await settle()
  expect(app.host.querySelector('[role=alert]')?.textContent).toContain('database is locked')
  expect(app.host.textContent).not.toContain('No comments yet')
})
