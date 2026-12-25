// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConfirmedAction, LatestCheck, ToolActionResult, ToolsEnvironmentReport } from '../../bindings'
import { buildDemoAppRelease, buildDemoToolsReport } from '../../demo/tools'
import { PROJECT, button, cleanup, click, renderApp, settle } from '../gitnexus/__tests__/harness'
import { useProjectStore } from '../../hooks/useProject'
import { ToolManager } from './ToolManager'

function localReport(patch: Partial<ToolsEnvironmentReport> = {}): ToolsEnvironmentReport {
  const demo = buildDemoToolsReport(PROJECT, 'now')
  return {
    ...demo,
    environment_kind: 'local',
    environment_label: 'This computer (Linux)',
    read_only: false,
    os: 'linux',
    arch: 'x86_64',
    ...patch,
  }
}

function result(patch: Partial<ToolActionResult> = {}): ToolActionResult {
  return {
    tool_id: 'openspec',
    action: 'update',
    outcome: 'succeeded',
    message: 'OpenSpec 2.4.2 is installed now.',
    environment_label: 'This computer (Linux)',
    command_preview: 'npm install -g @fission-ai/openspec@latest',
    output: 'added 1 package in 2s',
    truncated: false,
    ...patch,
  }
}

describe('ToolManager', () => {
  afterEach(() => cleanup())

  it('renders environment badge, summary, installed tools by group, versions, and statuses', async () => {
    const report = localReport()
    const { host } = await renderApp(<ToolManager />, {
      inspect_tools: () => report,
    })

    expect(host.querySelector('[data-testid="tools-env-badge"]')?.textContent).toContain(
      'This computer (Linux)',
    )
    expect(host.querySelector('[data-testid="tools-summary"]')?.textContent).toMatch(
      /^13 installed · 5 updates available · checked /,
    )

    for (const id of ['bd', 'openspec', 'gc', 'gitnexus']) {
      expect(host.querySelector(`[data-testid="tool-row-${id}"]`)).not.toBeNull()
    }
    const openspecRow = host.querySelector('[data-testid="tool-row-openspec"]')
    expect(openspecRow?.textContent).toContain('Update available')
    expect(openspecRow?.textContent).toContain('v2.4.1')
    expect(openspecRow?.textContent).toContain('v2.4.2')

    const gitnexusRow = host.querySelector('[data-testid="tool-row-gitnexus"]')
    expect(gitnexusRow?.textContent).toContain('Not installed')
  })

  it('shows confirmation preview with exact command before running and displays verified result', async () => {
    const report = localReport()
    const updatedOpenspec = {
      ...report.tools[1],
      status: 'up_to_date' as const,
      installed_version: '2.4.2',
      latest_version: '2.4.2',
    }
    const actionResult = result()
    let currentReport = report

    const { host, argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: () => currentReport,
      run_tool_action: () => {
        currentReport = {
          ...currentReport,
          tools: currentReport.tools.map((t) => (t.id === 'openspec' ? updatedOpenspec : t)),
        }
        return actionResult
      },
    })

    await click(button('Update OpenSpec'))

    // Must not execute until explicitly confirmed
    expect(argsOf('run_tool_action')).toEqual([])

    const confirmBox = host.querySelector('[data-testid="tool-confirm-openspec"]')
    expect(confirmBox).not.toBeNull()
    expect(confirmBox?.textContent).toContain('This computer (Linux)')
    expect(host.querySelector('[data-testid="tool-command-preview-openspec"]')?.textContent).toBe(
      'npm install -g @fission-ai/openspec@latest',
    )

    await click(button('Run this command'))

    expect(argsOf('run_tool_action')).toEqual([
      { targetPath: PROJECT, confirmed: { tool_id: 'openspec', action: 'update', command: 'npm install -g @fission-ai/openspec@latest', accepts_interruption: false } },
    ])
    const resultBox = host.querySelector('[data-testid="tool-result-openspec"]')
    expect(resultBox?.textContent).toContain('Done')
    expect(resultBox?.textContent).toContain('OpenSpec 2.4.2 is installed now.')
    expect(resultBox?.textContent).toContain('added 1 package in 2s')
  })

  it('closes confirmation preview on Cancel without running any action', async () => {
    const report = localReport()
    const { host, argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: () => report,
      run_tool_action: () => {
        throw new Error('should not run')
      },
    })

    await click(button('Install GitNexus'))
    expect(host.querySelector('[data-testid="tool-confirm-gitnexus"]')).not.toBeNull()

    await click(button('Cancel'))
    expect(host.querySelector('[data-testid="tool-confirm-gitnexus"]')).toBeNull()
    expect(argsOf('run_tool_action')).toEqual([])
  })

  it('offers other ways to install and runs the chosen one', async () => {
    const report = localReport()
    const tools = report.tools.map(tool => tool.id === 'openspec' ? { ...tool, installed: false } : tool)
    const { host, argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: () => ({ ...report, tools }),
      run_tool_action: () => result({ action: 'install' }),
    })
    await click(button('Install OpenSpec'))
    const ways = host.querySelector<HTMLSelectElement>('[data-testid="tool-confirm-openspec"] select')
    expect([...ways?.options ?? []].map(way => way.text)).toEqual(['npm', 'Its own installer'])
    const script = report.tools.find(tool => tool.id === 'openspec')?.plans.other_installs[0].command_preview ?? ''
    await act(async () => {
      if (!ways) return
      ways.value = script
      ways.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.querySelector('[data-testid="tool-command-preview-openspec"]')?.textContent).toBe(script)
    expect(host.textContent).toContain('needs no Node.js')
    await click(button('Run this command'))
    expect(argsOf('run_tool_action')[0].confirmed).toMatchObject({ action: 'install', command: script })
  })

  it('renders Demo mode as read-only preview and disables Confirm & Run', async () => {
    const demoReport = buildDemoToolsReport(PROJECT, 'now')
    const { host, argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: () => demoReport,
      run_tool_action: () => {
        throw new Error('must never execute in demo mode')
      },
    })

    expect(host.querySelector('[data-testid="tools-env-badge"]')?.textContent).toContain(
      'Demo (read-only)',
    )

    await click(button('Install GitNexus'))
    expect(host.querySelector('[data-testid="tool-command-preview-gitnexus"]')?.textContent).toBe(
      'npm install -g gitnexus@latest',
    )
    expect(host.querySelector('[data-testid="tools-demo-readonly-notice"]')).not.toBeNull()

    const confirmBtn = button('Run this command')
    expect(confirmBtn.disabled).toBe(true)
    expect(argsOf('run_tool_action')).toEqual([])
  })

  it('contacts the internet only when asked to check for updates', async () => {
    const { argsOf, host } = await renderApp(<ToolManager />, {
      inspect_tools: ({ check }) => check === 'now' ? localReport() : buildDemoToolsReport(PROJECT, 'known'),
      check_app_release: ({ check }) => buildDemoAppRelease(check as LatestCheck),
    })
    expect(argsOf('inspect_tools')).toEqual([{ targetPath: PROJECT, check: 'known' }])
    expect(host.textContent).not.toContain('Up to date')

    await click(button('Check for updates'))
    expect(argsOf('inspect_tools').slice(-1)[0]).toEqual({ targetPath: PROJECT, check: 'now' })
    expect(host.textContent).toContain('Update available')
  })

  it('stops the running command on Stop and when the wizard closes', async () => {
    for (const how of ['stop', 'close']) {
      let finish: (result: ToolActionResult) => void = () => {}
      const { host, argsOf } = await renderApp(<ToolManager />, {
        inspect_tools: () => localReport(),
        run_tool_action: () => new Promise((resolve) => { finish = resolve }),
        cancel_tool_action: () => true,
      })
      await click(button('Update OpenSpec'))
      await click(button('Run this command'))
      expect(argsOf('cancel_tool_action')).toHaveLength(0)
      expect(host.textContent).toContain('Leaving this page stops the command')

      if (how === 'stop') {
        await click(button('Stop'))
        finish(result({ outcome: 'cancelled', message: 'Stopped. OpenSpec may be only partly changed.' }))
        await settle()
        expect(host.querySelector('[data-testid="tool-result-openspec"]')?.textContent).toContain('Stopped')
      } else {
        await cleanup()
      }
      expect(argsOf('cancel_tool_action')).toHaveLength(1)
      await cleanup()
    }
  })

  it('shows a failed run as failed, with the reason and the output', async () => {
    const { host } = await renderApp(<ToolManager />, {
      inspect_tools: () => localReport(),
      run_tool_action: () => result({
        outcome: 'failed',
        message: 'The command failed with exit code 243.',
        output: 'npm error code EACCES',
      }),
    })
    await click(button('Update OpenSpec'))
    await click(button('Run this command'))
    const box = host.querySelector('[data-testid="tool-result-openspec"]')
    expect(box?.textContent).toContain('Failed')
    expect(box?.textContent).toContain('exit code 243')
    expect(box?.textContent).toContain('npm error code EACCES')
  })

  it('says that nothing is known when the first look fails', async () => {
    const { host } = await renderApp(<ToolManager />, { inspect_tools: () => { throw 'No route to host' } })
    expect(host.textContent).toContain('Could not look for the tools')
    expect(host.textContent).toContain('No route to host')
    expect(host.querySelector('[data-testid="tools-summary"]')).toBeNull()
  })

  it('names the last known version when a site does not answer', async () => {
    const report = localReport()
    const problem = 'The download site allows no more checks for now. Try again in an hour'
    const tools = report.tools.map(tool => ['gh', 'dolt'].includes(tool.id) ? { ...tool, installed: true, latest_check_error: problem, ...tool.id === 'dolt' && { latest_version: null } } : tool)
    const { host } = await renderApp(<ToolManager />, { inspect_tools: () => ({ ...report, tools }) })
    const row = (id: string) => host.querySelector(`[data-testid="tool-row-${id}"]`)?.textContent
    expect(row('gh')).toContain('v2.108.0')
    expect(row('gh')).toContain(`This was the newest version at the last check. ${problem}`)
    expect(row('dolt')).toContain(`Newest version unknown: ${problem}`)
  })

  it('links to the install help when it is not known where a copy gets new versions', async () => {
    const report = localReport()
    const text = 'BeadSpec+ does not know where this copy gets new versions.'
    const tools = report.tools.map(tool => tool.id === 'gh' ? { ...tool, latest_version: null, self_update: text, update_source_unknown: true } : tool)
    const { host } = await renderApp(<ToolManager />, { inspect_tools: () => ({ ...report, tools }) })
    const row = host.querySelector('[data-testid="tool-row-gh"]')
    expect(row?.textContent).toContain(`${text} Instructions`)
    expect([...row?.querySelectorAll('a') ?? []].map(link => link.getAttribute('href'))).toContain(report.tools.find(tool => tool.id === 'gh')?.install_help)
  })

  it('drops an open confirmation when another project becomes active', async () => {
    const { host, argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: ({ targetPath }) => localReport({ environment_label: String(targetPath) }),
    })
    await click(button('Update OpenSpec'))
    expect(host.querySelector('[data-testid="tool-confirm-openspec"]')).not.toBeNull()
    await act(async () => useProjectStore.setState({ activeProject: 'ssh://box/srv/app' }))
    await settle()
    expect(host.textContent).toContain('ssh://box/srv/app')
    expect(host.querySelector('[data-testid="tool-confirm-openspec"]')).toBeNull()
    expect(argsOf('run_tool_action')).toEqual([])
  })

  it('has no button but the reason and the official command where BeadSpec+ cannot update', async () => {
    const { host } = await renderApp(<ToolManager />, { inspect_tools: () => localReport() })
    const row = host.querySelector('[data-testid="tool-row-t3code"]')!
    expect(row.textContent).toContain('asks before it restarts')
    expect(row.querySelector('code + button')?.getAttribute('aria-label')).toBe('Copy: t3 update')
    expect([...row.querySelectorAll('button')].map(each => each.textContent)).not.toContain('Update')
  })

  it('warns before the update of a running agent and says so to the backend', async () => {
    const { host, argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: () => localReport(),
      run_tool_action: () => result({ tool_id: 'claude_code' }),
    })
    await click(button('Update Claude Code'))
    expect(host.querySelector('[data-testid="tool-confirm-claude_code"]')?.textContent).toContain('Claude Code is running')
    await click(button('Run this command'))
    expect(argsOf('run_tool_action')[0].confirmed).toMatchObject({ tool_id: 'claude_code', accepts_interruption: true })
  })

  it('offers the version before the last update again', async () => {
    const { argsOf } = await renderApp(<ToolManager />, { inspect_tools: () => localReport(), run_tool_action: () => result({ tool_id: 'ruflo', action: 'restore' }) })
    await click(button('Go back to Ruflo 3.87.0'))
    await click(button('Run this command'))
    expect(argsOf('run_tool_action')[0].confirmed).toMatchObject({ action: 'restore', command: 'npm install -g ruflo@3.87.0' })
  })

  describe('Update all', () => {
    const entry = (host: HTMLElement, id: string) => host.querySelector(`[data-testid="update-all-${id}"]`)!
    const box = (host: HTMLElement, id: string) => entry(host, id).querySelector<HTMLInputElement>('input')!

    it('lists each update, and selects nothing that has a warning or no command', async () => {
      const { host, argsOf } = await renderApp(<ToolManager />, { inspect_tools: () => localReport() })
      await click(button('Update all…'))
      expect(entry(host, 'codex').textContent).toMatch(/v0\.179\.0.*v0\.180\.0.*Release notes.*npm install -g @openai\/codex@latest/)
      expect(['openspec', 'gh', 'codex', 'claude_code', 't3code'].map(id => [box(host, id).checked, box(host, id).disabled])).toEqual([
        [true, false], [true, false], [true, false], [false, false], [false, true],
      ])
      expect(entry(host, 'claude_code').textContent).toContain('Claude Code is running')
      expect(button('Run 3 updates').disabled).toBe(false)
      expect(argsOf('run_tool_action')).toEqual([])
    })

    it('runs one after another, goes on after a failure and shows each result', async () => {
      const finish: Array<() => void> = []
      const { host, argsOf } = await renderApp(<ToolManager />, {
        inspect_tools: () => localReport(),
        run_tool_action: ({ confirmed }) => new Promise((resolve, reject) => {
          const { tool_id } = confirmed as ConfirmedAction
          finish.push(() => tool_id === 'gh' ? reject('Something changed') : resolve(result({ tool_id, outcome: tool_id === 'openspec' ? 'failed' : 'succeeded', message: `${tool_id} ran` })))
        }),
      })
      const ran = () => argsOf('run_tool_action').map(({ confirmed }) => (confirmed as ConfirmedAction).tool_id)
      await click(button('Update all…'))
      await click(button('Run 3 updates'))
      for (const expected of [['openspec'], ['openspec', 'gh'], ['openspec', 'gh', 'codex']]) {
        expect(ran()).toEqual(expected)
        finish[expected.length - 1]()
        await settle()
      }
      expect(entry(host, 'openspec').textContent).toContain('Failed')
      expect(entry(host, 'gh').textContent).toContain('Something changed')
      expect(entry(host, 'codex').textContent).toContain('codex ran')
      expect(host.textContent).toContain('1 updated, 2 failed')
    })

    it('keeps the results when the next look at the computer fails, until it works again', async () => {
      let isLost = false
      const { host } = await renderApp(<ToolManager />, {
        inspect_tools: () => { if (isLost) throw 'The connection to the SSH host was lost.'; return localReport() },
        run_tool_action: ({ confirmed }) => {
          const { tool_id } = confirmed as ConfirmedAction
          if (tool_id !== 'openspec') { isLost = true; throw 'The connection to the SSH host was lost.' }
          return result({ message: 'openspec ran' })
        },
      })
      await click(button('Update all…'))
      await click(button('Run 3 updates'))
      await settle()
      const check = () => {
        expect(entry(host, 'openspec').textContent).toContain('openspec ran')
        expect(entry(host, 'codex').textContent).toContain('The connection to the SSH host was lost.')
        expect(host.textContent).toContain('1 updated, 2 failed')
      }
      check()
      expect(host.textContent).toContain('Could not look for the tools again')
      isLost = false
      await click(button('Try again'))
      await settle()
      check()
      expect(host.textContent).not.toContain('Could not look for the tools again')
    })

    it('stops the running update and starts no other one', async () => {
      let finish: (value: ToolActionResult) => void = () => {}
      const { host, argsOf } = await renderApp(<ToolManager />, {
        inspect_tools: () => localReport(),
        run_tool_action: () => new Promise(resolve => { finish = resolve }),
        cancel_tool_action: () => true,
      })
      await click(button('Update all…'))
      await click(button('Run 3 updates'))
      await click(button('Stop'))
      expect(argsOf('cancel_tool_action')).toHaveLength(1)
      finish(result({ outcome: 'cancelled', message: 'Stopped.' }))
      await settle()
      expect(argsOf('run_tool_action')).toHaveLength(1)
      expect(host.textContent).toContain('0 updated, 3 stopped or not started')
    })
  })

  describe('Set up all', () => {
    it('plans and previews every command in order, runs them sequentially, and skips dependents on failure', async () => {
      const report = localReport()
      const missingTools = report.tools.map(tool =>
        ['node', 'bd', 'gitnexus'].includes(tool.id)
          ? {
              ...tool,
              installed: false,
              status: 'missing' as const,
              installed_version: null,
              plans: {
                ...tool.plans,
                install: tool.id === 'gitnexus'
                  ? { ...tool.plans.install, supported: false, command_preview: '', needs_first: 'node', notes: ['GitNexus needs Node.js.'] }
                  : tool.plans.install,
              },
            }
          : tool,
      )
      const setupPlan = {
        environment_label: 'SSH host: build-box',
        read_only: false,
        steps: [
          {
            tool_id: 'node',
            name: 'Node.js',
            action: 'install' as const,
            needed_for: ['GitNexus'],
            after: [],
            plan: {
              action: 'install' as const,
              supported: true,
              method: 'binary' as const,
              method_label: 'Direct download',
              command_preview: 'install-node.sh',
              manual_command: null,
              needs_first: null,
              notes: ['No administrator rights are needed.'],
            },
            install_help: 'https://nodejs.org/en/download',
            warnings: [],
          },
          {
            tool_id: 'bd',
            name: 'Beads',
            action: 'install' as const,
            needed_for: [],
            after: [],
            plan: {
              action: 'install' as const,
              supported: true,
              method: 'binary' as const,
              method_label: 'Direct download',
              command_preview: 'install-bd.sh',
              manual_command: null,
              needs_first: null,
              notes: [],
            },
            install_help: 'https://github.com/gastownhall/beads',
            warnings: [],
          },
          {
            tool_id: 'gitnexus',
            name: 'GitNexus',
            action: 'install' as const,
            needed_for: [],
            after: ['node'],
            plan: {
              action: 'install' as const,
              supported: true,
              method: 'npm' as const,
              method_label: 'npm',
              command_preview: 'npm install -g gitnexus@latest',
              manual_command: null,
              needs_first: null,
              notes: [],
            },
            install_help: 'https://github.com/abhigyanpatwari/GitNexus#readme',
            warnings: [],
          },
        ],
      }

      const { host, argsOf } = await renderApp(<ToolManager targetPath="ssh://build-box/srv/app" />, {
        inspect_tools: () => ({ ...report, environment_kind: 'ssh', environment_label: 'SSH host: build-box', tools: missingTools }),
        plan_tool_setup: () => setupPlan,
        run_tool_action: ({ confirmed }) => {
          const { tool_id } = confirmed as ConfirmedAction
          if (tool_id === 'node') {
            return result({ tool_id, action: 'install', outcome: 'failed', message: 'Checksum mismatch.' })
          }
          return result({ tool_id, action: 'install', outcome: 'succeeded', message: `${tool_id} installed.` })
        },
      })

      // GitNexus row shows Set up… because Node.js is needed first.
      expect(host.querySelector('[data-testid="tool-row-gitnexus"]')?.textContent).toContain('Set up…')

      await click(button('Set up all…'))
      await settle()
      expect(argsOf('plan_tool_setup')).toEqual([{ targetPath: 'ssh://build-box/srv/app', toolIds: ['bd', 'gitnexus'] }])
      expect(argsOf('run_tool_action')).toEqual([])

      const panel = host.querySelector('[data-testid="setup-all"]')!
      expect(panel.textContent).toContain('SSH host: build-box')
      expect(panel.textContent).toContain('Needed for: GitNexus')
      expect(panel.textContent).toContain('After: Node.js')
      expect(host.querySelector('[data-testid="setup-command-node"]')?.textContent).toBe('install-node.sh')
      expect(host.querySelector('[data-testid="setup-command-bd"]')?.textContent).toBe('install-bd.sh')
      expect(host.querySelector('[data-testid="setup-command-gitnexus"]')?.textContent).toBe('npm install -g gitnexus@latest')

      await click(button('Run 3 commands'))
      await settle()

      // Node.js failed -> independent Beads still ran -> dependent GitNexus was skipped.
      expect(argsOf('run_tool_action').map(({ confirmed }) => (confirmed as ConfirmedAction).tool_id)).toEqual(['node', 'bd'])
      expect(host.querySelector('[data-testid="setup-step-gitnexus"]')?.textContent).toContain('Skipped because Node.js did not finish.')
      expect(panel.textContent).toContain('1 done, 1 failed, 1 skipped')
    })

    it('keeps steps blocked by a terminal-only prerequisite out of automatic runs', async () => {
      const report = localReport()
      const missingGc = report.tools.map(tool =>
        tool.id === 'gc' ? { ...tool, installed: false, status: 'missing' as const, installed_version: null } : tool,
      )
      const { host, argsOf } = await renderApp(<ToolManager />, {
        inspect_tools: () => ({ ...report, tools: missingGc }),
        plan_tool_setup: () => ({
          environment_label: 'SSH host: ubuntu',
          read_only: false,
          steps: [
            {
              tool_id: 'brew',
              name: 'Homebrew',
              action: 'install' as const,
              needed_for: ['Gas City'],
              after: [],
              plan: {
                action: 'install' as const,
                supported: false,
                method: 'unknown' as const,
                method_label: 'By hand',
                command_preview: '',
                manual_command: '/bin/bash -c "install-brew"',
                needs_first: null,
                notes: ['Run this command in a terminal there.'],
              },
              install_help: 'https://docs.brew.sh/Installation',
              warnings: [],
            },
            {
              tool_id: 'gc',
              name: 'Gas City',
              action: 'install' as const,
              needed_for: [],
              after: ['brew'],
              plan: {
                action: 'install' as const,
                supported: true,
                method: 'homebrew' as const,
                method_label: 'Homebrew',
                command_preview: 'brew install gascity',
                manual_command: null,
                needs_first: null,
                notes: [],
              },
              install_help: 'https://docs.gascity.com',
              warnings: [],
            },
          ],
        }),
      })

      await click(button('Set up all…'))
      await settle()
      expect(host.querySelector('[data-testid="setup-by-hand-brew"]')?.textContent).toContain('install-brew')
      expect(host.querySelector('[data-testid="setup-step-gc"]')?.textContent).toContain('Waits for Homebrew')
      expect(button('Run 0 commands').disabled).toBe(true)
      expect(argsOf('run_tool_action')).toEqual([])
    })
  })
})
