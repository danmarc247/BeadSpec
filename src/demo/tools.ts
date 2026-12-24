import type { ToolActionKind, ToolActionResult, ToolsEnvironmentReport } from '../bindings'
import { fail } from './ipc'
import type { DemoOptions } from './options'

function demoEnvironmentLabel(targetPath: string | null): string {
  if (targetPath?.startsWith('ssh://')) {
    const rest = targetPath.slice('ssh://'.length)
    const host = rest.split('/')[0] || 'remote'
    return `Demo · SSH · ${host} (read-only)`
  }
  if (targetPath && (targetPath.startsWith('\\\\wsl.localhost\\') || targetPath.startsWith('wsl://'))) {
    const distro = targetPath.startsWith('wsl://')
      ? targetPath.slice('wsl://'.length).split('/')[0]
      : targetPath.slice('\\\\wsl.localhost\\'.length).split('\\')[0]
    return `Demo · WSL · ${distro || 'Ubuntu'} (read-only)`
  }
  return 'Demo (read-only)'
}

export function buildDemoToolsReport(
  targetPath: string | null,
  checkLatest: boolean,
  gitnexus: DemoOptions['gitnexus'] = 'off',
): ToolsEnvironmentReport {
  const gitnexusVersion = gitnexus === 'off' ? null : gitnexus === 'outdated' ? '1.6.2' : '1.6.12'
  return {
    environment_kind: 'demo',
    environment_label: demoEnvironmentLabel(targetPath),
    target_path: targetPath,
    read_only: true,
    os: 'macos',
    arch: 'arm64',
    package_managers: ['brew', 'npm', 'curl'],
    latest_checked: checkLatest,
    tools: [
      {
        id: 'bd',
        name: 'Beads',
        binary: 'bd',
        description: 'Stores your issues and their history. BeadSpec needs it to show them.',
        homepage: 'https://github.com/gastownhall/beads',
        installed: true,
        status: checkLatest ? 'up_to_date' : 'installed',
        resolved_path: '/opt/homebrew/bin/bd',
        installed_version: '1.4.2',
        latest_version: checkLatest ? '1.4.2' : null,
        min_supported_version: '1.3.0',
        install_method: 'homebrew',
        latest_check_error: null,
        notes: [],
        plans: {
          install: {
            action: 'install',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew install beads',
            notes: [],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew upgrade beads',
            notes: [
              'Back up important projects first: a new version can change how issues are stored. Reopen your project afterwards.',
            ],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew uninstall beads',
            notes: [
              'This removes only the program. Your projects, issues, plans and settings stay.',
              'Homebrew also removes programs that it installed only for this one, which can include Beads (bd) and Dolt.',
            ],
          },
        },
      },
      {
        id: 'openspec',
        name: 'OpenSpec',
        binary: 'openspec',
        description: 'Keeps written plans for changes, and checks them. Needed to review and create plans.',
        homepage: 'https://github.com/Fission-AI/OpenSpec',
        installed: true,
        status: checkLatest ? 'update_available' : 'installed',
        resolved_path: '/opt/homebrew/bin/openspec',
        installed_version: '2.4.1',
        latest_version: checkLatest ? '2.4.2' : null,
        min_supported_version: null,
        install_method: 'npm',
        latest_check_error: null,
        notes: [],
        plans: {
          install: {
            action: 'install',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g @fission-ai/openspec@latest',
            notes: [
              'Needs Node.js 22.20 or newer.',
            ],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g @fission-ai/openspec@latest',
            notes: [
              'Needs Node.js 22.20 or newer.',
            ],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm uninstall -g @fission-ai/openspec',
            notes: [
              'This removes only the program. Your projects, issues, plans and settings stay.',
            ],
          },
        },
      },
      {
        id: 'gc',
        name: 'Gas City',
        binary: 'gc',
        description: 'Runs coding agents that work on your issues. Optional.',
        homepage: 'https://github.com/gastownhall/gascity',
        installed: true,
        status: checkLatest ? 'up_to_date' : 'installed',
        resolved_path: '/opt/homebrew/bin/gc',
        installed_version: '1.5.3',
        latest_version: checkLatest ? '1.5.3' : null,
        min_supported_version: null,
        install_method: 'homebrew',
        latest_check_error: null,
        notes: [],
        plans: {
          install: {
            action: 'install',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew install gascity',
            notes: [],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew upgrade gascity',
            notes: [
              'Homebrew also updates Beads (bd) when needed. Run `gc start` for each city afterwards.',
            ],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew uninstall gascity',
            notes: [
              'First stop your cities with `gc stop`, then run `gc supervisor uninstall`. Otherwise its background service stays behind.',
              'This removes only the program. Your projects, issues, plans and settings stay.',
              'Homebrew also removes programs that it installed only for this one, which can include Beads (bd) and Dolt.',
            ],
          },
        },
      },
      {
        id: 'gitnexus',
        name: 'GitNexus',
        binary: 'gitnexus',
        description: 'Maps your code, to show what a change can affect. Optional.',
        homepage: 'https://github.com/abhigyanpatwari/GitNexus',
        installed: gitnexusVersion !== null,
        status: gitnexusVersion === null ? 'missing'
          : gitnexus === 'outdated' ? 'outdated_unsupported'
          : checkLatest ? 'up_to_date' : 'installed',
        resolved_path: gitnexusVersion && '/opt/homebrew/bin/gitnexus',
        installed_version: gitnexusVersion,
        latest_version: checkLatest ? '1.6.12' : null,
        min_supported_version: '1.6.5',
        install_method: gitnexusVersion ? 'npm' : 'unknown',
        latest_check_error: null,
        notes: [],
        plans: {
          install: {
            action: 'install',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g gitnexus@latest',
            notes: [
              'Uses about 1.9 GB of disk space and needs Node.js 22.18 or 24.11 and newer.',
            ],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g gitnexus@latest',
            notes: [
              'Uses about 1.9 GB of disk space and needs Node.js 22.18 or 24.11 and newer.',
            ],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm uninstall -g gitnexus',
            notes: [
              'This removes only the program. Your projects, issues, plans and settings stay.',
            ],
          },
        },
      },
    ],
  }
}

/** `failing` pretends to run a command, to show what a failed run looks like. */
export function createToolsHandlers({ tools: mode, gitnexus, openspec, gascity }: Pick<DemoOptions, 'tools' | 'gitnexus' | 'openspec' | 'gascity'>) {
  const isMissing = (id: string) =>
    (id === 'gc' ? gascity === 'not-installed' : mode === 'missing') || (id === 'openspec' && openspec === 'off')
  const report = (targetPath: string | null, checkLatest: boolean): ToolsEnvironmentReport => {
    const demo = buildDemoToolsReport(targetPath, checkLatest, gitnexus)
    const preview = {
      ...demo,
      tools: demo.tools.map(tool => isMissing(tool.id) ? { ...tool, installed: false, status: 'missing' as const, resolved_path: null, installed_version: null } : tool),
    }
    return mode !== 'failing'
      ? preview
      : { ...preview, read_only: false, environment_label: 'Demo (nothing is really run)' }
  }
  return {
    inspectTools: report,
    cancelToolAction: () => false,
    runToolAction: (
      targetPath: string | null,
      toolId: string,
      action: ToolActionKind,
      confirmedCommand: string,
    ): ToolActionResult => {
      if (mode !== 'failing') return fail('This is the demo. Commands are shown but not run.')
      return {
        tool_id: toolId,
        action,
        outcome: 'failed',
        message: 'The command failed with exit code 243.',
        environment_label: report(targetPath, false).environment_label,
        command_preview: confirmedCommand,
        output: [
          'npm error code EACCES',
          'npm error syscall mkdir',
          'npm error path /usr/local/lib/node_modules/@fission-ai',
          'npm error errno -13',
          "npm error Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules/@fission-ai'",
          'npm error The operation was rejected by your operating system.',
        ].join('\n'),
        truncated: false,
      }
    },
  }
}
