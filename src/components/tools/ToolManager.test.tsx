// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolActionResult, ToolsEnvironmentReport } from '../../bindings'
import { buildDemoToolsReport } from '../../demo/tools'
import { PROJECT, button, cleanup, click, renderApp } from '../gitnexus/__tests__/harness'
import { ToolManager } from './ToolManager'

function localReport(patch: Partial<ToolsEnvironmentReport> = {}): ToolsEnvironmentReport {
  const demo = buildDemoToolsReport(PROJECT, true)
  return {
    ...demo,
    environment_kind: 'local',
    environment_label: 'Local (Linux x86_64)',
    read_only: false,
    os: 'linux',
    arch: 'x86_64',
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
      'Local (Linux x86_64)',
    )
    expect(host.querySelector('[data-testid="tools-summary"]')?.textContent).toBe(
      '3 of 4 installed · 1 update available',
    )

    for (const id of ['bd', 'openspec', 'gc', 'gitnexus']) {
      expect(host.querySelector(`[data-testid="tool-row-${id}"]`)).not.toBeNull()
    }
    const openspecRow = host.querySelector('[data-testid="tool-row-openspec"]')
    expect(openspecRow?.textContent).toContain('Update available')
    expect(openspecRow?.textContent).toContain('v0.12.0')
    expect(openspecRow?.textContent).toContain('v0.14.1')

    const gitnexusRow = host.querySelector('[data-testid="tool-row-gitnexus"]')
    expect(gitnexusRow?.textContent).toContain('Not installed')
  })

  it('shows confirmation preview with exact command before running and displays verified result', async () => {
    const report = localReport()
    const updatedOpenspec = {
      ...report.tools[1],
      status: 'up_to_date' as const,
      installed_version: '0.14.1',
      latest_version: '0.14.1',
    }
    const actionResult: ToolActionResult = {
      tool_id: 'openspec',
      action: 'update',
      outcome: 'succeeded',
      message: 'OpenSpec 0.14.1 is installed now.',
      environment_label: 'This computer (Linux)',
      command_preview: 'npm install -g @fission-ai/openspec@latest',
      output: 'added 1 package in 2s',
      truncated: false,
    }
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
    expect(confirmBox?.textContent).toContain('Local (Linux x86_64)')
    expect(host.querySelector('[data-testid="tool-command-preview-openspec"]')?.textContent).toBe(
      'npm install -g @fission-ai/openspec@latest',
    )

    await click(button('Confirm & Run'))

    expect(argsOf('run_tool_action')).toEqual([
      { targetPath: PROJECT, toolId: 'openspec', action: 'update', confirmedCommand: 'npm install -g @fission-ai/openspec@latest' },
    ])
    const resultBox = host.querySelector('[data-testid="tool-result-openspec"]')
    expect(resultBox?.textContent).toContain('Done')
    expect(resultBox?.textContent).toContain('OpenSpec 0.14.1 is installed now.')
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
      'npm install -g gitnexus',
    )
    expect(host.querySelector('[data-testid="tools-demo-readonly-notice"]')).not.toBeNull()

    const confirmBtn = button('Confirm & Run')
    expect(confirmBtn.disabled).toBe(true)
    expect(argsOf('run_tool_action')).toEqual([])
  })

  it('re-fetches with checkLatest=true when Check for updates is clicked', async () => {
    const report = localReport()
    const { argsOf } = await renderApp(<ToolManager />, {
      inspect_tools: () => report,
    })

    const before = argsOf('inspect_tools').length
    await click(button('Check for updates'))
    const calls = argsOf('inspect_tools')
    expect(calls.length).toBeGreaterThan(before)
    expect(calls[calls.length - 1]).toEqual({ targetPath: PROJECT, checkLatest: true })
  })
})
