// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolActionResult, ToolsEnvironmentReport } from '../../bindings'
import { buildDemoToolsReport } from '../../demo/tools'
import { PROJECT, button, cleanup, click, renderApp, settle } from '../gitnexus/__tests__/harness'
import { useProjectStore } from '../../hooks/useProject'
import { ToolManager } from './ToolManager'

function localReport(patch: Partial<ToolsEnvironmentReport> = {}): ToolsEnvironmentReport {
  const demo = buildDemoToolsReport(PROJECT, true)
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

  it('renders environment badge, summary, all 4 tools, versions, and statuses', async () => {
    const report = localReport()
    const { host } = await renderApp(<ToolManager />, {
      inspect_tools: () => report,
    })

    expect(host.querySelector('[data-testid="tools-env-badge"]')?.textContent).toContain(
      'This computer (Linux)',
    )
    expect(host.querySelector('[data-testid="tools-summary"]')?.textContent).toBe(
      '3 of 4 installed · 1 update available',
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
      { targetPath: PROJECT, toolId: 'openspec', action: 'update', confirmedCommand: 'npm install -g @fission-ai/openspec@latest' },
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

  it('renders Demo mode as read-only preview and disables Confirm & Run', async () => {
    const demoReport = buildDemoToolsReport(PROJECT, true)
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
      inspect_tools: ({ checkLatest }) => {
        const report = localReport()
        return checkLatest
          ? report
          : {
              ...report,
              latest_checked: false,
              tools: report.tools.map((t) => (t.installed ? { ...t, status: 'installed', latest_version: null } : t)),
            }
      },
    })
    expect(argsOf('inspect_tools')).toEqual([{ targetPath: PROJECT, checkLatest: false }])
    expect(host.textContent).not.toContain('Up to date')

    await click(button('Check for updates'))
    expect(argsOf('inspect_tools').slice(-1)[0]).toEqual({ targetPath: PROJECT, checkLatest: true })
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
})
