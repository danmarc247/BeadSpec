// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { HARBOR, click, closeApp, find, renderApp, row, text } from '../../../test/app'
import { commit, commits, pulls } from './fixtures'

afterEach(closeApp)

const handlers = {
  list_linked_commits: () => commits([commit()]),
  list_linked_pull_requests: () => pulls([]),
}

it('reads commits and pull requests of an issue only when its tab is opened', async () => {
  const { id } = HARBOR.tasks[0]
  const { calls } = await renderApp({ handlers, hash: { taskId: id } })
  await click(row(id))
  const traced = () => calls.filter(call => call.command.startsWith('list_linked'))
  expect(traced()).toEqual([])
  const tab = find('[role=tab]', 'Code changes')
  await click(tab)
  expect(text()).toContain('Reject overlapping reservations')
  expect(traced().map(call => call.args.subject)).toEqual([{ kind: 'issue', id }, { kind: 'issue', id }])
})

it('offers the same for an OpenSpec change', async () => {
  const { calls } = await renderApp({
    handlers: {
      ...handlers,
      list_changes: () => [{ name: 'add-berths', slug: 'add-berths', is_archived: false }],
    },
    hash: { view: 'changes', openspec: { change: 'add-berths', section: 'code' } },
  })
  expect(find('[role=tab]', 'Code changes').getAttribute('aria-selected')).toBe('true')
  expect(text()).toContain('Reject overlapping reservations')
  expect(calls.find(call => call.command === 'list_linked_commits')?.args.subject)
    .toEqual({ kind: 'change', name: 'add-berths', slug: 'add-berths' })
})

it('reads nothing from git or GitHub while Git views are off, even for a saved address of the tab', async () => {
  const { calls } = await renderApp({
    handlers: { ...handlers, list_changes: () => [{ name: 'add-berths', slug: 'add-berths', is_archived: false }] },
    hash: { view: 'changes', openspec: { change: 'add-berths', section: 'code' } },
    modules: { enableGitCodeViews: false },
  })
  const { id } = HARBOR.tasks[0]
  await closeApp()
  const issue = await renderApp({ handlers, hash: { taskId: id }, modules: { enableGitCodeViews: false } })
  await click(row(id))
  expect(text()).not.toContain('Code changes')
  const commands = [...calls, ...issue.calls].map(call => call.command)
  expect(commands).toContain('list_changes')
  expect(commands).toContain('get_task')
  expect(commands.filter(name => /linked|git_refs|commit|pull_request/.test(name))).toEqual([])
})
