// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArchivePreview, ChangeInfo, ChangeSummary, Task, ValidationReport } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { useChangeDialog } from '../../../stores/changeDialog'
import { useStillNeeded } from '../../../stores/stillNeeded'
import { useWorkspaceStore } from '../../../stores/workspace'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { HARBOR } from '../../../test/app'
import { CleanUp } from '../CleanUp'

const PROJECT = '/projects/harbor'
const issue = (id: string, values: Partial<Task> = {}): Task =>
  ({ ...HARBOR.tasks[0], id, title: `Issue ${id}`, status: 'open', labels: [], assignee: null, is_system: false, updated_at: new Date().toISOString(), ...values })
const info = (name: string, values: Partial<ChangeInfo> = {}): ChangeInfo =>
  ({ name, slug: name, is_archived: false, has_proposal: true, has_design: false, has_tasks: true, task_files: ['tasks.md'], last_modified: '100', specs: [], ...values })
const finished = (name: string, beads: ChangeSummary['beads'] = { state: 'not_imported' }): ChangeSummary =>
  ({ info: info(name), tasks: { state: 'counted', done: 2, total: 2 }, beads })
const REPORT: ValidationReport = { total: 2, passed: 2, items: [] }

interface Setup { changes?: ChangeSummary[]; issues?: Task[]; report?: ValidationReport; project?: string; refuse?: string; stuck?: string }

async function open({ changes = [], issues = [], report = REPORT, project = PROJECT, refuse, stuck }: Setup) {
  useProjectStore.setState({ activeProject: project })
  let left = changes
  const calls = mockCommands({
    list_tasks: () => ({ tasks: issues, total_count: issues.length, revision: 1 }),
    list_change_summaries: () => ({ revision: 1, beads_error: null, changes: left }),
    validate_specs: () => report,
    preview_archive: ({ change }): ArchivePreview => ({
      archived_as: `2026-12-24-${String(change)}`, refusal: change === refuse ? { code: 'archive_validation_failed', message: 'Validation failed', fix: null } : null, unfinished_tasks: false, merges: [], warnings: [], fingerprint: 'f', agent_actions: { before: [], completed: [], problem: null },
    }),
    archive_change: ({ change }) => {
      left = left.filter(summary => summary.info.name !== change)
      return `2026-12-24-${String(change)}`
    },
    delete_archived_changes: ({ names }) => {
      left = left.filter(summary => summary.info.name === stuck || !(names as string[]).includes(summary.info.name))
      return (names as string[]).map(name => ({ name, error: name === stuck ? 'Permission denied' : null }))
    },
  })
  const onNavigate = vi.fn()
  const { host } = await renderApp(<CleanUp project={project} onNavigate={onNavigate} />)
  await settle()
  return { host, calls, onNavigate, archived: () => calls.filter(call => call.command === 'archive_change').map(call => call.args.change) }
}
const box = (name: string) => [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find(input => input.getAttribute('aria-label') === name)!
const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')!

beforeEach(() => {
  useStillNeeded.setState({ projects: {} })
  useChangeDialog.setState({ request: null })
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState())
})
afterEach(cleanupApps)

describe('CleanUp', () => {
  it('archives the chosen changes one after another, only after the preview was confirmed', async () => {
    const { host, archived } = await open({ changes: [finished('a'), finished('b'), finished('c')] })
    expect(host.textContent).toContain('Finished changes (3)')
    expect(host.textContent).toContain('Check passed')
    await click(box('Select a'))
    await click(box('Select c'))
    await click(button('Archive 2 changes…'))
    await settle()
    expect(dialog().textContent).toContain('Changes no main spec.')
    expect(archived()).toEqual([])
    // A key pressed too early must not archive anything.
    expect(document.activeElement).toBe(button('Cancel'))

    await click(button('Archive 2 changes'))
    await settle()
    expect(archived()).toEqual(['a', 'c'])
    expect(dialog().textContent).toContain('2 of 2 changes archived.')
    expect(dialog().textContent).toContain('Archived as 2026-12-24-a')
    await click(button('Done'))
    await settle()
    expect(host.textContent).toContain('Finished changes (1)')
  })

  it('leaves out a change that OpenSpec refuses', async () => {
    const { archived } = await open({ changes: [finished('a'), finished('b')], refuse: 'a' })
    await click(box('Select all changes'))
    await click(button('Archive 2 changes…'))
    await settle()
    expect(dialog().textContent).toContain('It cannot be archived and is left out.')
    await click(button('Archive 1 change'))
    await settle()
    expect(archived()).toEqual(['b'])
  })

  it('shows what the check found, and does not offer a change with errors', async () => {
    const report: ValidationReport = { total: 2, passed: 1, items: [{
      id: 'a', kind: 'change', valid: false, issues: [{ level: 'ERROR', path: 'berths/spec.md', line: null, message: 'ADDED "Keys" must include at least one scenario' }],
    }] }
    const { host } = await open({ changes: [finished('a'), finished('b')], report })
    expect(host.textContent).toContain('Check failed')
    expect(host.textContent).toContain('1 message from the check')
    expect(box('Select a').disabled).toBe(true)
    await click(box('Select all changes'))
    expect(findButton('Archive 1 change…')).toBeTruthy()
  })

  it('offers to close the open epics of archived changes', async () => {
    const epic = issue('E-1', { task_type: 'epic', labels: ['openspec:a'] })
    const { host } = await open({
      issues: [epic], changes: [finished('a', { state: 'imported', done: 2, total: 2, epic_id: 'E-1', upstream: [], downstream: [] })],
    })
    expect(host.textContent).toContain('The epic E-1 is still open.')
    await click(box('Select a'))
    await click(button('Archive 1 change…'))
    await settle()
    await click(button('Archive 1 change'))
    await settle()
    await click(button('Close E-1…'))
    expect(useChangeDialog.getState().request).toMatchObject({ issues: [{ id: 'E-1' }], change: { kind: 'close' } })
  })

  it('says what is missing in nearly finished changes, and opens them', async () => {
    const { host, onNavigate } = await open({ changes: [finished('a', { state: 'imported', done: 1, total: 2, epic_id: null, upstream: [], downstream: [] })] })
    expect(host.textContent).toContain('No change is ready to archive.')
    expect(host.textContent).toContain('All tasks are ticked, but 1 of 2 issues is open.')
    await click(button('a'))
    expect(onNavigate).toHaveBeenCalledWith({ change: 'a', section: 'overview' })
  })

  it('offers the archive for finished changes of an SSH project', async () => {
    await open({ project: 'ssh://dev@example/srv/harbor', changes: [finished('a')] })
    await click(box('Select a'))
    expect(button('Archive 1 change…').hasAttribute('disabled')).toBe(false)
  })

  it('lists forgotten issues with the reason, and closes none without a question', async () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString()
    const { host, calls } = await open({ issues: [issue('H-1', { updated_at: old }), issue('H-2', { labels: ['openspec:lost'] }), issue('H-3')] })
    expect(host.textContent).toContain('Issues that look forgotten (2)')
    expect(host.textContent).toContain('Its change lost is not in openspec/changes.')
    expect(host.textContent).toContain('Not changed for 200 days, and it has no assignee.')

    await click(box('Select all issues'))
    await click(button('Close 2 issues…'))
    expect(useChangeDialog.getState().request?.issues.map(({ id }) => id)).toEqual(['H-2', 'H-1'])
    expect(calls.some(call => call.command === 'change_issues')).toBe(false)
  })

  it('remembers what is still needed, and asks again on request', async () => {
    const { host } = await open({ issues: [issue('H-2', { labels: ['openspec:lost'] })] })
    await click(box('Select H-2'))
    await click(button('Still needed'))
    expect(host.textContent).toContain('Issues that look forgotten (0)')
    expect(host.textContent).toContain('Still needed (1)')
    await click(button('Ask about H-2 again'))
    expect(host.textContent).toContain('Issues that look forgotten (1)')
  })

  const archived = (name: string): ChangeSummary => ({ ...finished(name), info: info(name, { is_archived: true, slug: name.slice(11) }) })
  const deleted = (calls: Awaited<ReturnType<typeof open>>['calls']) => calls.filter(call => call.command === 'delete_archived_changes').map(call => call.args.names)

  it('deletes archived changes of a certain age, after a dialog that names them', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const { host, calls } = await open({ changes: [archived(`${today}-new`), archived('2025-02-01-tides'), archived('2025-01-01-boats')] })
    expect(host.textContent).toContain('Archived changes (3)')
    const age = host.querySelector<HTMLSelectElement>('select[aria-label="Age of the archived changes"]')!
    await act(async () => { age.value = '90'; age.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(box(`Select ${today}-new`)).toBeUndefined()
    await click(box('Select all archived changes'))
    await click(button('Delete 2 changes…'))
    expect([...dialog().querySelectorAll('li')].map(row => row.textContent)).toEqual(['2025-01-01-boats', '2025-02-01-tides'])
    expect(dialog().textContent).toContain('BeadSpec+ cannot undo this.')
    expect(deleted(calls)).toEqual([])
    await click(button('Delete 2 changes'))
    await settle()
    expect(deleted(calls)).toEqual([['2025-01-01-boats', '2025-02-01-tides']])
    expect(dialog()).toBeNull()
    expect(host.textContent).toContain('Archived changes (1)')
  })

  it('names the archived changes that could not be deleted', async () => {
    await open({ changes: [archived('2025-02-01-tides'), archived('2025-01-01-boats')], stuck: '2025-02-01-tides' })
    await click(box('Select all archived changes'))
    await click(button('Delete 2 changes…'))
    await click(button('Delete 2 changes'))
    await settle()
    expect(dialog().querySelector('[role=alert]')?.textContent).toContain('2025-02-01-tides: Permission denied')
    expect(dialog().textContent).not.toContain('2025-01-01-boats')
  })

  it('has no section for the archive when it is empty', async () => {
    const { host } = await open({ changes: [finished('a')] })
    expect(host.textContent).not.toContain('Archived changes')
  })
})
