import type {
  InstallMethod,
  ProjectToolPins,
  ToolActionKind,
  ToolStatus,
  ToolVersionPin,
  ToolsEnvironmentReport,
} from '../bindings'

export type PinMatchStatus = 'match' | 'drift' | 'missing'

export interface PinAlignmentPreview {
  supported: boolean
  action: ToolActionKind
  command: string | null
  manualInstructions: string | null
}

export interface PinnedToolComparison {
  pin: ToolVersionPin
  tool: ToolStatus | null
  name: string
  status: PinMatchStatus
  installedVersion: string | null
  pinnedVersion: string
  alignment: PinAlignmentPreview
}

export interface PinDriftSummary {
  total: number
  matched: number
  drifted: number
  missing: number
  needsAlignment: number
}

const NPM_PACKAGES: Readonly<Record<string, { pkg: string; flags?: readonly string[] }>> = {
  bd: { pkg: '@beads/bd' },
  openspec: { pkg: '@fission-ai/openspec' },
  gitnexus: { pkg: 'gitnexus' },
  ruflo: { pkg: 'ruflo' },
  claude_code: { pkg: '@anthropic-ai/claude-code' },
  codex: { pkg: '@openai/codex' },
  opencode: { pkg: '@opencode/cli' },
  pi: { pkg: '@earendil-works/pi-coding-agent', flags: ['--ignore-scripts'] },
  openchamber: { pkg: '@openchamber/web' },
  t3code: { pkg: 't3' },
  paseo: { pkg: '@getpaseo/cli' },
}

const JS_PREFIX: Readonly<Partial<Record<InstallMethod, string>>> = {
  npm: 'npm install -g',
  bun: 'bun add -g',
  pnpm: 'pnpm add -g',
  yarn: 'yarn global add',
}

/** Normalize a version string for comparison by trimming whitespace and a leading `v`/`V`. */
export function normalizePinVersion(version: string | null | undefined): string | null {
  if (!version) return null
  const trimmed = version.trim().replace(/^v/i, '')
  return trimmed.length > 0 ? trimmed : null
}

/** Check whether an installed version satisfies a pinned version (exact or major/minor prefix). */
export function versionsMatchPin(installed: string | null | undefined, pinned: string): boolean {
  const normInstalled = normalizePinVersion(installed)
  const normPinned = normalizePinVersion(pinned)
  if (!normInstalled || !normPinned) return false
  if (normInstalled === normPinned) return true
  // Support partial pins such as `22` or `22.20` matching `22.20.0`.
  if (/^\d+(?:\.\d+)?$/.test(normPinned)) {
    return normInstalled.startsWith(`${normPinned}.`)
  }
  return false
}

function buildAlignmentPreview(
  pin: ToolVersionPin,
  tool: ToolStatus | null,
  status: PinMatchStatus,
  report: ToolsEnvironmentReport,
  sourceFile: string | null,
): PinAlignmentPreview {
  const action: ToolActionKind = status === 'missing' ? 'install' : 'update'
  if (status === 'match') {
    return { supported: false, action, command: null, manualInstructions: null }
  }

  const normalized = normalizePinVersion(pin.pinned_version) ?? pin.pinned_version
  const npmInfo = NPM_PACKAGES[pin.tool_id]
  const name = tool?.name ?? pin.raw_name

  const method: InstallMethod = tool?.installed
    ? tool.install_method
    : report.package_managers.includes('npm')
      ? 'npm'
      : 'unknown'

  const jsPrefix = JS_PREFIX[method]
  if (npmInfo && jsPrefix) {
    const flags = npmInfo.flags?.length ? `${npmInfo.flags.join(' ')} ` : ''
    return {
      supported: true,
      action,
      command: `${jsPrefix} ${flags}${npmInfo.pkg}@${normalized}`,
      manualInstructions: null,
    }
  }

  const managerHint = sourceFile === 'mise.toml'
    ? 'Run `mise install` in the project directory'
    : sourceFile === '.tool-versions'
      ? 'Run `asdf install` in the project directory'
      : 'Install with mise/asdf or the tool’s installer'

  const reason = method === 'homebrew'
    ? `Homebrew does not support arbitrary version pinning for ${name}. ${managerHint} to get v${normalized}.`
    : method === 'apt' || method === 'dnf'
      ? `System packages (${method}) cannot be pinned arbitrarily here. ${managerHint} to get ${name} v${normalized}.`
      : npmInfo
        ? `${name} is not managed by npm here. Run \`npm install -g ${npmInfo.pkg}@${normalized}\` or ${managerHint.toLowerCase()}.`
        : `${name} does not support automatic version pinning here. ${managerHint} to get v${normalized}.`

  return {
    supported: false,
    action,
    command: null,
    manualInstructions: reason,
  }
}

/** Compare project-level pinned versions against the probed environment report. */
export function comparePinnedTools(
  projectPins: ProjectToolPins,
  report: ToolsEnvironmentReport,
): PinnedToolComparison[] {
  const byId = new Map(report.tools.map(tool => [tool.id, tool]))
  return projectPins.pins.map(pin => {
    const tool = byId.get(pin.tool_id) ?? null
    const installedVersion = normalizePinVersion(tool?.installed_version)
    const pinnedVersion = normalizePinVersion(pin.pinned_version) ?? pin.pinned_version
    const status: PinMatchStatus = !tool || !tool.installed
      ? 'missing'
      : versionsMatchPin(installedVersion, pinnedVersion)
        ? 'match'
        : 'drift'

    return {
      pin,
      tool,
      name: tool?.name ?? pin.raw_name,
      status,
      installedVersion,
      pinnedVersion,
      alignment: buildAlignmentPreview(pin, tool, status, report, projectPins.source_file),
    }
  })
}

export function summarizePinDrift(items: readonly PinnedToolComparison[]): PinDriftSummary {
  let matched = 0
  let drifted = 0
  let missing = 0
  for (const item of items) {
    if (item.status === 'match') matched += 1
    else if (item.status === 'drift') drifted += 1
    else missing += 1
  }
  return {
    total: items.length,
    matched,
    drifted,
    missing,
    needsAlignment: drifted + missing,
  }
}
