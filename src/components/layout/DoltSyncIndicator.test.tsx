// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { PROJECT, click, closeApp, find, renderApp, settle } from '../../test/app'

afterEach(closeApp)

describe('DoltSyncIndicator', () => {
  it('renders nothing when no Dolt remote is configured', async () => {
    await renderApp({
      handlers: {
        get_dolt_sync_status: () => ({
          has_remote: false,
          remote_name: null,
          summary: 'No Dolt remote configured.',
          raw_output: '',
        }),
      },
    })
    await settle(5)
    expect(document.querySelector('[data-testid="dolt-sync-indicator"]')).toBeNull()
  })

  it('renders nothing when the project has no Beads', async () => {
    const app = await renderApp({
      handlers: {
        detect_project_capabilities: () => ({
          has_beads: false,
          has_openspec: true,
          has_gas_city: false,
          has_gitnexus: false,
          has_git: true,
          detected_trackers: [],
        }),
        get_dolt_sync_status: () => ({
          has_remote: true,
          remote_name: 'origin',
          summary: 'On branch main — clean (remote: origin).',
          raw_output: 'On branch main',
        }),
      },
    })
    await settle(5)
    expect(document.querySelector('[data-testid="dolt-sync-indicator"]')).toBeNull()
    expect(app.calls.some(call => call.command === 'get_dolt_sync_status')).toBe(false)
  })

  it('shows the Dolt pill and requires confirmation before pulling or pushing', async () => {
    const app = await renderApp({
      handlers: {
        get_dolt_sync_status: () => ({
          has_remote: true,
          remote_name: 'origin',
          summary: 'On branch main — clean (remote: origin).',
          raw_output: 'On branch main\nnothing to commit',
        }),
        run_dolt_sync: ({ action }) => ({
          action,
          succeeded: true,
          summary: action === 'pull' ? 'Pulled latest commits.' : 'Pushed to origin.',
          raw_output: 'ok',
        }),
      },
    })
    await settle(5)

    const pill = document.querySelector<HTMLButtonElement>('[data-testid="dolt-sync-indicator"]')
    expect(pill).not.toBeNull()
    expect(pill!.textContent).toContain('Dolt')

    await click(pill!)
    const popover = document.querySelector<HTMLElement>('[data-testid="dolt-sync-popover"]')
    expect(popover).not.toBeNull()
    expect(popover!.textContent).toContain('origin')
    expect(popover!.textContent).toContain('On branch main — clean (remote: origin).')

    // First click opens confirmation without running the command yet.
    await click(find('button', /Pull \(bd dolt pull\)/, popover!))
    expect(app.calls.some(call => call.command === 'run_dolt_sync')).toBe(false)
    expect(document.querySelector('[data-testid="dolt-sync-confirm"]')?.textContent).toContain('bd dolt pull')

    // Confirm runs bd dolt pull and displays the result.
    await click(find('button', 'Confirm', popover!))
    await settle(5)
    const syncCalls = app.calls.filter(call => call.command === 'run_dolt_sync')
    expect(syncCalls).toHaveLength(1)
    expect(syncCalls[0].args).toMatchObject({ projectPath: PROJECT, action: 'pull' })
    expect(popover!.textContent).toContain('Pulled latest commits.')
  })

  it('disables Pull and Push in view-only mode', async () => {
    await renderApp({
      settings: {
        projectPermissions: { [PROJECT]: 'view_only' },
      },
      handlers: {
        get_dolt_sync_status: () => ({
          has_remote: true,
          remote_name: 'origin',
          summary: 'Remote origin configured.',
          raw_output: '',
        }),
      },
    })
    await settle(5)

    const pill = document.querySelector<HTMLButtonElement>('[data-testid="dolt-sync-indicator"]')
    expect(pill).not.toBeNull()
    await click(pill!)

    const popover = document.querySelector<HTMLElement>('[data-testid="dolt-sync-popover"]')!
    const pullBtn = find('button', /Pull \(bd dolt pull\)/, popover) as HTMLButtonElement
    const pushBtn = find('button', /Push \(bd dolt push\)/, popover) as HTMLButtonElement
    expect(pullBtn.disabled).toBe(true)
    expect(pushBtn.disabled).toBe(true)
  })

  it('keeps result, question and refresh with the project that they are about', async () => {
    const OTHER = '/projects/tides'
    let finish = (_result: unknown) => {}
    const app = await renderApp({
      handlers: {
        get_dolt_sync_status: ({ projectPath }) => ({ has_remote: true, remote_name: 'origin', summary: `Status of ${String(projectPath)}`, raw_output: '' }),
        run_dolt_sync: () => new Promise(resolve => { finish = resolve }),
      },
    })
    await settle(5)
    const { useProjectStore } = await import('../../hooks/useProject')
    const popover = () => document.querySelector<HTMLElement>('[data-testid="dolt-sync-popover"]')!
    const show = async (project: string) => {
      await act(async () => useProjectStore.setState({ activeProject: project }))
      await settle(5)
      if (!popover()) await click(document.querySelector('[data-testid="dolt-sync-indicator"]')!)
    }
    const pull = () => find('button', /Pull \(bd dolt pull\)/, popover()) as HTMLButtonElement
    const readings = (project: string) => app.calls.filter(call => call.command === 'get_dolt_sync_status' && call.args.projectPath === project).length

    await click(document.querySelector('[data-testid="dolt-sync-indicator"]')!)
    await click(pull())
    await click(find('button', 'Confirm', popover()))

    await show(OTHER)
    expect(popover().textContent).toContain(`Status of ${OTHER}`)
    expect(document.querySelector('[data-testid="dolt-sync-confirm"]')).toBeNull()
    expect(pull().disabled).toBe(false)
    const before = { own: readings(PROJECT), other: readings(OTHER) }

    await act(async () => finish({ action: 'pull', succeeded: true, summary: 'Pulled 3 commits.', raw_output: '' }))
    await settle(5)
    expect(popover().textContent).not.toContain('Pulled 3 commits.')
    expect(readings(OTHER)).toBe(before.other)

    await show(PROJECT)
    expect(popover().textContent).toContain('Pulled 3 commits.')
    expect(readings(PROJECT)).toBeGreaterThan(before.own)
  })
})
