import type { ToolsEnvironmentReport } from '../bindings'
import { fail } from './ipc'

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
): ToolsEnvironmentReport {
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
        description: 'Issue tracker CLI and local Dolt database engine (required, v1.3+).',
        homepage: 'https://github.com/gastownhall/beads',
        installed: true,
        status: 'up_to_date',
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
            command_preview: 'brew install bd',
            notes: [],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew upgrade bd',
            notes: [
              'Reconnect your project or restart BeadSpec after updating bd if a local Dolt server is active.',
            ],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew uninstall bd',
            notes: [
              'Reconnect your project or restart BeadSpec after updating bd if a local Dolt server is active.',
            ],
          },
        },
      },
      {
        id: 'openspec',
        name: 'OpenSpec',
        binary: 'openspec',
        description: 'Spec-driven change proposals, validation, and archiving.',
        homepage: 'https://github.com/Fission-AI/OpenSpec',
        installed: true,
        status: checkLatest ? 'update_available' : 'up_to_date',
        resolved_path: '/opt/homebrew/bin/openspec',
        installed_version: '0.12.0',
        latest_version: checkLatest ? '0.14.1' : null,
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
            command_preview: 'npm install -g @fission-ai/openspec',
            notes: [],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g @fission-ai/openspec@latest',
            notes: [],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm uninstall -g @fission-ai/openspec',
            notes: [],
          },
        },
      },
      {
        id: 'gc',
        name: 'Gas City',
        binary: 'gc',
        description: 'Multi-agent city supervisor, convoys, rigs, and orders.',
        homepage: 'https://github.com/gastownhall/gascity',
        installed: true,
        status: 'up_to_date',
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
            notes: [],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'homebrew',
            method_label: 'Homebrew',
            command_preview: 'brew uninstall gascity',
            notes: [],
          },
        },
      },
      {
        id: 'gitnexus',
        name: 'GitNexus',
        binary: 'gitnexus',
        description: 'Codebase symbol graph, execution flows, and impact analysis.',
        homepage: 'https://www.npmjs.com/package/gitnexus',
        installed: false,
        status: 'missing',
        resolved_path: null,
        installed_version: null,
        latest_version: checkLatest ? '0.4.0' : null,
        min_supported_version: null,
        install_method: 'unknown',
        latest_check_error: null,
        notes: [],
        plans: {
          install: {
            action: 'install',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g gitnexus',
            notes: [],
          },
          update: {
            action: 'update',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm install -g gitnexus@latest',
            notes: [],
          },
          uninstall: {
            action: 'uninstall',
            supported: true,
            method: 'npm',
            method_label: 'npm',
            command_preview: 'npm uninstall -g gitnexus',
            notes: [],
          },
        },
      },
    ],
  }
}

export function createToolsHandlers() {
  return {
    inspectTools: (targetPath: string | null, checkLatest: boolean) =>
      buildDemoToolsReport(targetPath, checkLatest),
    cancelToolAction: () => false,
    runToolAction: () =>
      fail('Demo mode is read-only. Tool actions are shown as previews and are not executed.'),
  }
}
