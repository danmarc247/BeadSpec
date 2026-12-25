// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { HARBOR, PROJECT, click, closeApp, find, renderApp, settle, type Handlers } from '../../test/app'

afterEach(closeApp)

const baseHealthHandlers: Handlers = {
  bd_doctor: () => '{"checks":[{"name":"Schema","status":"ok"}],"overall_ok":true}',
  bd_lint: () => '{"total":0,"issues":0,"results":[]}',
  bd_stale: () => '[]',
  bd_orphans: () => '[]',
  bd_preflight: () => '[ ] Tests pass: run them',
}

const sampleOrphans = [
  {
    id: HARBOR.tasks[0].id,
    title: HARBOR.tasks[0].title,
    commit_ref: '4c1f0aa',
    detail: `Merged commit for ${HARBOR.tasks[0].id}`,
  },
  {
    id: HARBOR.tasks[1].id,
    title: HARBOR.tasks[1].title,
    commit_ref: '9e2b11c',
    detail: `Merged commit for ${HARBOR.tasks[1].id}`,
  },
]

describe('OrphansPanel', () => {
  it('lists merged orphans, opens issue links, and closes selected orphans after confirmation', async () => {
    let remaining = [...sampleOrphans]
    const app = await renderApp({
      hash: { view: 'health' },
      handlers: {
        ...baseHealthHandlers,
        list_merged_orphans: () => remaining,
        update_task_field: ({ issueId, field, value }) => {
          if (field === 'status' && value === 'closed') {
            remaining = remaining.filter(item => item.id !== issueId)
          }
          return { output: '' }
        },
      },
    })
    await settle(5)

    const panel = document.querySelector<HTMLElement>('[data-testid="orphans-panel"]')
    expect(panel).not.toBeNull()
    expect(panel!.textContent).toContain(sampleOrphans[0].title)
    expect(panel!.textContent).toContain('4c1f0aa')

    // Close button starts disabled until an orphan is selected.
    const closeBtn = find('button', /Close selected orphans/, panel!) as HTMLButtonElement
    expect(closeBtn.disabled).toBe(true)

    // Select the first orphan.
    const checkbox = panel!.querySelector<HTMLInputElement>(`input[aria-label="Select ${sampleOrphans[0].id}"]`)!
    await click(checkbox)
    expect(checkbox.checked).toBe(true)

    // First click opens inline confirmation without closing yet.
    await click(find('button', /Close selected orphans \(1\)/, panel!))
    expect(app.calls.some(call => call.command === 'update_task_field')).toBe(false)
    expect(document.querySelector('[data-testid="orphans-close-confirm"]')).not.toBeNull()

    // Confirm closes the selected orphan and refreshes project data.
    const listTasksBefore = app.calls.filter(call => call.command === 'list_tasks').length
    await click(find('button', 'Confirm close', panel!))
    await settle(5)

    const closeCalls = app.calls.filter(call => call.command === 'update_task_field')
    expect(closeCalls).toHaveLength(1)
    expect(closeCalls[0].args).toMatchObject({
      projectPath: PROJECT,
      issueId: sampleOrphans[0].id,
      field: 'status',
      value: 'closed',
    })
    expect(app.calls.filter(call => call.command === 'list_tasks').length).toBeGreaterThan(listTasksBefore)
    expect(panel!.textContent).toContain('Closed 1 orphan issue.')

    // Clicking the remaining orphan's title opens that issue.
    await click(find('button', sampleOrphans[1].title, panel!))
    expect(app.activeTab()).toBe(sampleOrphans[1].id)
  })

  it('disables selection and closing in view-only mode', async () => {
    await renderApp({
      hash: { view: 'health' },
      settings: {
        projectPermissions: { [PROJECT]: 'view_only' },
      },
      handlers: {
        ...baseHealthHandlers,
        list_merged_orphans: () => sampleOrphans,
      },
    })
    await settle(5)

    const panel = document.querySelector<HTMLElement>('[data-testid="orphans-panel"]')!
    const checkbox = panel.querySelector<HTMLInputElement>(`input[aria-label="Select ${sampleOrphans[0].id}"]`)!
    expect(checkbox.disabled).toBe(true)
    expect(panel.textContent).toContain('View only')
  })

  it('hides and never queries merged orphans when Git views are off', async () => {
    const app = await renderApp({
      hash: { view: 'health' },
      handlers: {
        ...baseHealthHandlers,
        list_merged_orphans: () => sampleOrphans,
      },
      modules: { preset: 'pm', enableOpenSpec: true, enableGasCity: true, enableGitCodeViews: false },
    })
    await settle(5)

    expect(document.querySelector('[data-testid="orphans-panel"]')).toBeNull()
    expect(app.calls.some(call => call.command === 'list_merged_orphans')).toBe(false)
  })
})
