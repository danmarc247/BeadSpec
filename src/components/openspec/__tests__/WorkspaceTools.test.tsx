// @vitest-environment jsdom
import { feedbackUrl } from '../OpenSpecFeedback'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type as typeText } from '../../../test/renderApp'
import { WorkspaceTools } from '../WorkspaceTools'

const project = '/projects/harbor'
afterEach(cleanupApps)

async function selectTool(value: string) {
  const select = document.querySelector<HTMLSelectElement>('select[aria-label="OpenSpec tool"]')!
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
}

describe('OpenSpec workspace tools', () => {
  it('loads one report for the active project and keeps terminal examples copy-only', async () => {
    const calls = mockCommands({
      inspect_open_spec: () => JSON.stringify({ root: { healthy: true, path: '/shared/plans' } }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('Project links are healthy.')
    expect(document.body.textContent).toContain('/shared/plans')
    await selectTool('guide')
    expect(button('Copy: openspec update')).toBeTruthy()
    expect(document.body.textContent).not.toContain('/shared/plans')
    expect(calls.filter(call => call.command === 'inspect_open_spec').map(call => call.args)).toEqual([
      { projectPath: project, report: 'doctor' },
    ])
  })

  it('shows a retryable failure and pages long workset lists', async () => {
    let attempts = 0
    const worksets = Array.from({ length: 26 }, (_, i) => ({ name: `workset-${i}` }))
    mockCommands({
      inspect_open_spec: ({ report }) => {
        if (report === 'doctor') return '{"root":{"healthy":false}}'
        if (report !== 'workset list') throw 'Unexpected report'
        if (++attempts === 1) throw 'Command unavailable'
        return JSON.stringify({ worksets })
      },
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('Project links need attention.')
    await selectTool('workset list')
    expect(document.body.textContent).toContain('Command unavailable')
    await click(button('Try again'))
    expect(document.body.textContent).toContain('workset-24')
    expect(document.body.textContent).not.toContain('workset-25')
    await click(button('Show more (1 left)'))
    expect(document.body.textContent).toContain('workset-25')
  })
})

describe('OpenSpec management', () => {
  const changeSelect = async (target: HTMLSelectElement, value: string) => {
    await act(async () => {
      target.value = value
      target.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
  }

  it('requires a new review after changing the setup tool', async () => {
    const calls = mockCommands({
      inspect_open_spec: () => '{}',
      manage_open_spec: ({ operation, value }) => operation === 'preview-init'
        ? JSON.stringify({ command: `openspec init --tools ${value}`, allowed: true, token: `confirm-${value}` }) : 'Setup complete',
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await selectTool('manage')
    await click(button('Review action'))
    expect(document.body.textContent).toContain('openspec init --tools none')
    await changeSelect(document.querySelectorAll('select')[2]!, 'codex')
    expect(document.body.textContent).not.toContain('Confirm · Set up project tools')
    await changeSelect(document.querySelectorAll('select')[2]!, 'github-copilot')
    expect(document.body.textContent).toContain('Copilot cloud setup is skipped.')
    await click(button('Review action'))
    await click(button('Confirm · Set up project tools'))
    expect(document.body.textContent).toContain('Setup complete')
    expect(calls.filter(call => call.command === 'manage_open_spec').map(call => call.args)).toEqual([
      { projectPath: project, operation: 'preview-init', value: 'none' },
      { projectPath: project, operation: 'preview-init', value: 'codex,github-copilot' },
      { projectPath: project, operation: 'init', value: 'codex,github-copilot#confirm-codex,github-copilot' },
    ])
  })

  it('passes registration IDs for workset membership and previews removal separately', async () => {
    const calls = mockCommands({
      inspect_open_spec: () => JSON.stringify({ stores: [{ id: 'plans', root: '/projects/plans' }, { id: 'current', root: project }] }),
      manage_open_spec: () => JSON.stringify({ command: 'openspec workset create', allowed: true, token: 't' }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await selectTool('manage')
    await changeSelect(document.querySelectorAll('select')[1]!, 'workset')
    await typeText(document.querySelector<HTMLInputElement>('input[placeholder="team-planning"]')!, 'fleet')
    expect(document.querySelectorAll('input[type=checkbox]')).toHaveLength(1)
    await click(document.querySelector('input[type=checkbox]')!)
    await click(button('Review action'))
    await changeSelect(document.querySelectorAll('select')[1]!, 'unregister')
    await changeSelect(document.querySelectorAll('select')[2]!, 'plans')
    await click(button('Review action'))
    expect(calls.filter(call => call.command === 'manage_open_spec').map(call => call.args)).toEqual([
      { projectPath: project, operation: 'preview-workset', value: 'fleet,plans' },
      { projectPath: project, operation: 'preview-unregister', value: 'plans' },
    ])
  })

  it('previews the named workspace before exporting', async () => {
    const calls = mockCommands({
      inspect_open_spec: () => '{}',
      manage_open_spec: () => JSON.stringify({ command: 'openspec context', allowed: true, token: 't' }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await selectTool('manage')
    await changeSelect(document.querySelectorAll('select')[1]!, 'export')
    await typeText(document.querySelector<HTMLInputElement>('input[placeholder="team-planning"]')!, 'fleet')
    await click(button('Review action'))
    expect(calls.filter(call => call.command === 'manage_open_spec').map(call => call.args)).toEqual([
      { projectPath: project, operation: 'preview-export', value: 'fleet.code-workspace' },
    ])
    await click(button('Confirm · Export a VS Code workspace'))
    expect(calls[calls.length - 1]?.args).toMatchObject({ operation: 'export', value: 'fleet.code-workspace#t' })
  })

  it('shows what an update would ask and passes on the answer', async () => {
    const asks = { asks: true, changes: [], failures: [], notes: [{ code: 'legacy-artifacts', message: '' }] }
    const calls = mockCommands({
      inspect_open_spec: () => '{}',
      manage_open_spec: ({ operation, value }) => operation === 'update' ? 'Updated'
        : JSON.stringify({ command: `openspec update ${value}`, allowed: value !== '', detail: { ...asks, asks: value !== 'force' }, token: 't' }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await selectTool('manage')
    await changeSelect(document.querySelectorAll('select')[1]!, 'update')
    await click(button('Review action'))
    expect(document.body.textContent).toContain('Remove files that an older OpenSpec version created?')
    expect(button('Review action').hasAttribute('disabled')).toBe(true)
    expect(button('Answer in a terminal')).toBeTruthy()
    await click(document.querySelector('input[type=radio][value=force]')!)
    await click(button('Review action'))
    await click(button('Confirm · Update instructions'))
    expect(document.body.textContent).toContain('Updated')
    expect(document.body.textContent).not.toContain('OpenSpec would ask')
    expect(calls.filter(call => call.command === 'manage_open_spec').map(call => call.args)).toEqual([
      { projectPath: project, operation: 'preview-update', value: '' },
      { projectPath: project, operation: 'preview-update', value: 'force' },
      { projectPath: project, operation: 'update', value: 'force#t' },
    ])
  })

  it('does not run an update that would fail', async () => {
    mockCommands({
      inspect_open_spec: () => '{}',
      manage_open_spec: () => JSON.stringify({ command: 'openspec update', allowed: false, detail: { asks: true, changes: [], failures: [{ tool: 'codex', error: 'No access' }] } }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await selectTool('manage')
    await changeSelect(document.querySelectorAll('select')[1]!, 'update')
    await click(button('Review action'))
    expect(document.body.textContent).toContain('No access')
    expect(button('Confirm · Update instructions').hasAttribute('disabled')).toBe(true)
  })

  it.each(['ssh://host/project', 'wsl://Ubuntu/home/project'])('manages OpenSpec where %s is', async path => {
    mockCommands({ inspect_open_spec: () => '{}' })
    await renderApp(<WorkspaceTools project={path} onClose={() => {}} />)
    expect(document.querySelector('option[value=manage]')).not.toBeNull()
    expect(document.querySelector('option[value=custom]')).not.toBeNull()
  })
})

it('keeps feedback on the OpenSpec issue form and encodes user text', () => {
  const url = new URL(feedbackUrl('Update & verify #42', 'a=1&template=other'))
  expect(url.origin + url.pathname).toBe('https://github.com/Fission-AI/OpenSpec/issues/new')
  expect(url.searchParams.get('what_happened')).toBe('Update & verify #42')
  expect(url.searchParams.get('repro')).toBe('a=1&template=other')
  expect(url.searchParams.getAll('template')).toEqual(['bug_report.yml'])
})
