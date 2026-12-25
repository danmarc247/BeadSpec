// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ProjectToolPins, ToolActionResult, ToolsEnvironmentReport } from '../../bindings'
import { buildDemoToolsReport } from '../../demo/tools'
import { PROJECT, button, cleanup, click, queryButton, renderApp } from '../gitnexus/__tests__/harness'
import { PinnedVersionsPanel } from './PinnedVersionsPanel'
import { ToolManager } from './ToolManager'

function localReport(patch: Partial<ToolsEnvironmentReport> = {}): ToolsEnvironmentReport {
  return {
    ...buildDemoToolsReport(PROJECT, 'now', 'off'),
    environment_kind: 'local',
    environment_label: 'This computer (Linux)',
    read_only: false,
    os: 'linux',
    arch: 'x86_64',
    ...patch,
  }
}

const SAMPLE_PINS: ProjectToolPins = {
  source_file: '.beadspec-tools.json',
  pins: [
    { tool_id: 'bd', pinned_version: '1.4.2', raw_name: 'bd' },
    { tool_id: 'openspec', pinned_version: '2.4.2', raw_name: 'openspec' },
    { tool_id: 'gc', pinned_version: '1.5.0', raw_name: 'gc' },
    { tool_id: 'gitnexus', pinned_version: '1.6.12', raw_name: 'gitnexus' },
  ],
}

describe('PinnedVersionsPanel', () => {
  afterEach(async () => {
    window.localStorage.clear()
    await cleanup()
  })

  it('does not render in ToolManager when the open project has no pins', async () => {
    const { host } = await renderApp(<ToolManager />, {
      inspect_tools: () => localReport(),
      read_project_tool_pins: () => ({ source_file: null, pins: [] }),
    })

    expect(host.querySelector('[data-testid="pinned-versions-panel"]')).toBeNull()
  })

  it('renders manifest source, per-tool status badges, and confirmation drawer before running alignments', async () => {
    const report = localReport()
    const { host, argsOf } = await renderApp(
      <PinnedVersionsPanel pins={SAMPLE_PINS} report={report} targetPath={PROJECT} />,
      {
        list_environments: () => [],
        run_tool_action: ({ confirmed }): ToolActionResult => ({
          tool_id: String((confirmed as { tool_id: string }).tool_id),
          action: (confirmed as { action: ToolActionResult['action'] }).action,
          outcome: 'succeeded',
          message: 'Aligned successfully.',
          environment_label: 'This computer (Linux)',
          command_preview: String((confirmed as { command: string }).command),
          output: 'added 1 package',
          truncated: false,
        }),
      },
    )

    expect(host.querySelector('[data-testid="pinned-source-file"]')?.textContent).toBe('.beadspec-tools.json')
    expect(host.querySelector('[data-testid="pinned-summary"]')?.textContent).toContain('2 drifted')
    expect(host.querySelector('[data-testid="pinned-summary"]')?.textContent).toContain('1 missing')
    expect(host.querySelector('[data-testid="pinned-tool-bd"]')?.textContent).toContain('Match')
    expect(host.querySelector('[data-testid="pinned-tool-openspec"]')?.textContent).toContain('Drift')
    expect(host.querySelector('[data-testid="pinned-tool-gitnexus"]')?.textContent).toContain('Missing')

    // Multi-environment note is hidden when no SSH/WSL hosts are configured
    expect(host.querySelector('[data-testid="multi-env-drift-note"]')).toBeNull()

    // Open alignment drawer
    await click(button('Align to project versions…'))
    expect(host.querySelector('[data-testid="pin-alignment-drawer"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="pin-align-cmd-openspec"]')?.textContent).toBe(
      'npm install -g @fission-ai/openspec@2.4.2',
    )
    expect(host.querySelector('[data-testid="pin-align-cmd-gitnexus"]')?.textContent).toBe(
      'npm install -g gitnexus@1.6.12',
    )
    expect(host.querySelector('[data-testid="pin-align-manual-gc"]')?.textContent).toContain('Homebrew')

    // Nothing runs until confirmed
    expect(argsOf('run_tool_action')).toEqual([])

    await click(button('Run 2 alignments'))
    expect(argsOf('run_tool_action')).toEqual([
      {
        targetPath: PROJECT,
        confirmed: {
          tool_id: 'openspec',
          action: 'update',
          command: 'npm install -g @fission-ai/openspec@2.4.2',
          accepts_interruption: false,
        },
      },
      {
        targetPath: PROJECT,
        confirmed: {
          tool_id: 'gitnexus',
          action: 'install',
          command: 'npm install -g gitnexus@1.6.12',
          accepts_interruption: false,
        },
      },
    ])
  })

  it('shows multi-environment drift note when SSH or WSL environments are configured', async () => {
    const report = localReport()
    const { host } = await renderApp(
      <PinnedVersionsPanel
        pins={{ source_file: 'mise.toml', pins: [{ tool_id: 'bd', pinned_version: '1.4.2', raw_name: 'bd' }] }}
        report={report}
        targetPath={PROJECT}
      />,
      {
        list_environments: () => [
          { id: 'local', kind: 'local', label: 'This computer', detail: null, project_count: 1, online: true },
          { id: 'ssh:build-box', kind: 'remote_ssh', label: 'build-box', detail: null, project_count: 0, online: null },
        ],
      },
    )

    expect(host.querySelector('[data-testid="multi-env-drift-note"]')).not.toBeNull()
    expect(queryButton('Environments & Web View')).toBeDefined()
    expect(queryButton('Align to project versions…')).toBeUndefined()
  })
})
