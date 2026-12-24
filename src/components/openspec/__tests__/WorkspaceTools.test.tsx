// @vitest-environment jsdom
import { feedbackUrl } from '../OpenSpecFeedback'
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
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
  it('loads only the chosen report of the active project', async () => {
    const calls = mockCommands({
      inspect_open_spec: () => JSON.stringify({ root: { healthy: true, path: '/shared/plans' } }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('Project links are healthy.')
    expect(document.body.textContent).toContain('/shared/plans')
    await selectTool('update')
    expect(document.body.textContent).not.toContain('/shared/plans')
    expect(calls.filter(call => call.command === 'inspect_open_spec').map(call => call.args)).toEqual([
      { projectPath: project, report: 'doctor' },
    ])
  })

  it('shows a retryable failure and pages long lists', async () => {
    let attempts = 0
    const changes = Array.from({ length: 26 }, (_, i) => ({ name: `change-${i}` }))
    mockCommands({
      inspect_open_spec: ({ report }) => {
        if (report === 'doctor') return '{"root":{"healthy":false}}'
        if (report !== 'status --all') throw 'Unexpected report'
        if (++attempts === 1) throw 'Command unavailable'
        return JSON.stringify({ changes })
      },
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('Project links need attention.')
    await selectTool('status --all')
    expect(document.body.textContent).toContain('Command unavailable')
    await click(button('Try again'))
    expect(document.body.textContent).toContain('change-24')
    expect(document.body.textContent).not.toContain('change-25')
    await click(button('Show more (1 left)'))
    expect(document.body.textContent).toContain('change-25')
  })
})

describe('Update instructions', () => {
  it('shows what an update would ask and passes on the answer', async () => {
    const asks = { asks: true, changes: [], failures: [], notes: [{ code: 'legacy-artifacts', message: '' }] }
    const calls = mockCommands({
      inspect_open_spec: () => '{}',
      manage_open_spec: ({ operation, value }) => operation === 'update' ? 'Updated'
        : JSON.stringify({ command: `openspec update ${value}`, allowed: value !== '', detail: { ...asks, asks: value !== 'force' }, token: 't' }),
    })
    await renderApp(<WorkspaceTools project={project} onClose={() => {}} />)
    await selectTool('update')
    await click(button('Review update'))
    expect(document.body.textContent).toContain('Remove files that an older OpenSpec version created?')
    expect(button('Review update').hasAttribute('disabled')).toBe(true)
    expect(button('Answer in a terminal')).toBeTruthy()
    await click(document.querySelector('input[type=radio][value=force]')!)
    await click(button('Review update'))
    await click(button('Update instructions'))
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
    await selectTool('update')
    await click(button('Review update'))
    expect(document.body.textContent).toContain('No access')
    expect(button('Update instructions').hasAttribute('disabled')).toBe(true)
  })

  it.each(['ssh://host/project', 'wsl://Ubuntu/home/project'])('offers the same pages for %s', async path => {
    mockCommands({ inspect_open_spec: () => '{}' })
    await renderApp(<WorkspaceTools project={path} onClose={() => {}} />)
    expect(document.querySelector('option[value=update]')).not.toBeNull()
    expect(document.querySelector('option[value=lifecycle]')).not.toBeNull()
    expect(document.querySelector('option[value=external]')).not.toBeNull()
  })
})

it('keeps feedback on the OpenSpec issue form and encodes user text', () => {
  const url = new URL(feedbackUrl('Update & verify #42', 'a=1&template=other'))
  expect(url.origin + url.pathname).toBe('https://github.com/Fission-AI/OpenSpec/issues/new')
  expect(url.searchParams.get('what_happened')).toBe('Update & verify #42')
  expect(url.searchParams.get('repro')).toBe('a=1&template=other')
  expect(url.searchParams.getAll('template')).toEqual(['bug_report.yml'])
})
