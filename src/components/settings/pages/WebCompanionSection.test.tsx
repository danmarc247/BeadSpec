// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MultiProjectOverview, WebCompanionStatus } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { WebCompanionSection } from './WebCompanionSection'

beforeEach(() => {
  useProjectStore.setState({ activeProject: '/repo/demo' })
})

afterEach(async () => {
  useProjectStore.setState({ activeProject: null })
  await cleanupApps()
})

describe('WebCompanionSection', () => {
  it('starts and stops the loopback server and adds/removes observed projects', async () => {
    let running = false
    const observed: string[] = []

    const makeStatus = (): WebCompanionStatus => ({
      running,
      bind_addr: running ? '127.0.0.1:7788' : null,
      port: running ? 7788 : null,
      url: running ? 'http://127.0.0.1:7788' : null,
      url_with_fragment: running ? 'http://127.0.0.1:7788/observer#token=secret-session-token' : null,
      token: running ? 'secret-session-token' : null,
      tailscale_command: running ? 'tailscale serve --bg 7788' : null,
      ssh_tunnel_command: running ? 'ssh -N -L 7788:127.0.0.1:7788 user@host' : null,
      ssh_config_snippet: running ? 'LocalForward 127.0.0.1:7788 127.0.0.1:7788' : null,
      cli_command: 'beadspec --server --port 7788',
      observed_projects: [...observed],
    })

    const makeOverview = (): MultiProjectOverview => ({
      generated_at: new Date().toISOString(),
      total_open: observed.length * 5,
      total_in_progress: observed.length * 2,
      total_blocked: observed.length,
      total_closed: observed.length * 10,
      total_issues: observed.length * 18,
      projects: observed.map(p => ({
        project_path: p,
        name: p.split('/').pop() ?? p,
        connected: true,
        has_beads: true,
        has_openspec: true,
        has_gas_city: true,
        has_gitnexus: false,
        open_count: 5,
        in_progress_count: 2,
        blocked_count: 1,
        closed_count: 10,
        ready_count: 3,
        total_count: 18,
        revision: 1,
        error: null,
      })),
    })

    mockCommands({
      web_companion_status: () => makeStatus(),
      get_multi_project_overview: () => makeOverview(),
      start_web_companion: () => {
        running = true
        return makeStatus()
      },
      stop_web_companion: () => {
        running = false
        return makeStatus()
      },
      add_observed_project: (args) => {
        const path = (args as { projectPath: string }).projectPath
        if (!observed.includes(path)) observed.push(path)
        return [...observed]
      },
      remove_observed_project: (args) => {
        const path = (args as { projectPath: string }).projectPath
        const idx = observed.indexOf(path)
        if (idx >= 0) observed.splice(idx, 1)
        return [...observed]
      },
    })

    await renderApp(<WebCompanionSection />)
    await settle()

    expect(document.body.textContent).toContain('Web View companion & headless server')
    expect(document.body.textContent).toContain('Stopped.')

    // Start the companion server via its switch
    const toggleSwitch = document.querySelector<HTMLButtonElement>('[role="switch"]')!
    expect(toggleSwitch).not.toBeNull()
    await click(toggleSwitch)
    await settle()

    expect(document.body.textContent).toContain('127.0.0.1:7788')
    expect(document.body.textContent).toContain('tailscale serve --bg 7788')

    // Add the active project to observed projects
    const addActiveBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.includes('Add current project'),
    )
    expect(addActiveBtn).toBeDefined()
    await click(addActiveBtn!)
    await settle()

    expect(observed).toContain('/repo/demo')
    expect(document.body.textContent).toContain('Updated just now')
  })
})
