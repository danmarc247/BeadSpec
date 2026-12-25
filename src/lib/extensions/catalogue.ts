/**
 * Curated catalogue of maintained extensions for Beads, OpenSpec, Gas City and GitNexus.
 *
 * Source: extensions survey verified on 2026-12-23. Every entry is off by default and set per
 * project. Installable entries show exact commands, licence and access scope before confirmation.
 * Blocked tools (licence rider) are never offered here.
 */

import type { IntegrationId } from '../projectGovernance'

export const EXTENSION_ECOSYSTEMS = ['beads', 'openspec', 'gascity', 'gitnexus'] as const
export type ExtensionEcosystem = (typeof EXTENSION_ECOSYSTEMS)[number]

export type ExtensionKind = 'installable' | 'link_only'

export interface ExtensionEntry {
  id: string
  name: string
  ecosystem: ExtensionEcosystem
  summary: string
  licence: string
  /** Extra licence condition that must be shown before installing, such as non-commercial terms. */
  licenceNotice?: string
  /** ISO date when this entry's source, pin and licence were checked. */
  lastVerified: string
  /** Plain description of what files, network hosts and commands this extension touches. */
  accessScope: string
  kind: ExtensionKind
  homepage: string
  /** Exact pinned command preview for installable entries. Never auto-executed. */
  installCommand?: string
  /** Exact command preview to remove an installed entry. */
  removeCommand?: string
  /** Optional pinned version or commit shown on the card. */
  pinnedVersion?: string
  /** Marked advanced when the tool has few users, strict limits, or edits agent config files. */
  level?: 'basic' | 'advanced'
  /** Important caveat shown alongside the card and preview. */
  limits?: string
  /** For link-only entries: why BeadSpec+ links to it rather than installing it. */
  linkOnlyReason?: string
}

/** Blocked tools that must never appear in the catalogue or install commands. */
export const BLOCKED_EXTENSION_IDS = [
  'cass',
  'beads_viewer',
  'beads_rust',
  'beads_viewer_rust',
  'bead-forge',
] as const

export const ECOSYSTEM_LABELS: Record<ExtensionEcosystem, string> = {
  beads: 'Beads',
  openspec: 'OpenSpec',
  gascity: 'Gas City',
  gitnexus: 'GitNexus',
}

export function extensionIntegrationId(ecosystem: ExtensionEcosystem): IntegrationId | null {
  switch (ecosystem) {
    case 'beads':
      return null
    case 'openspec':
      return 'openspec'
    case 'gascity':
      return 'gascity'
    case 'gitnexus':
      return 'gitnexus'
  }
}

export const EXTENSION_CATALOGUE: readonly ExtensionEntry[] = [
  // ── Installable entries (7) ───────────────────────────────────────────────
  {
    id: 'openspec-schema-minimalist',
    name: 'Short plan (minimalist schema)',
    ecosystem: 'openspec',
    kind: 'installable',
    level: 'basic',
    pinnedVersion: 'commit 866b163',
    summary: 'Shorter OpenSpec workflow with specs and tasks only, without proposal or design files.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope:
      'Fetches commit 866b163 from github.com during install only. Verifies file checksums, copies files into openspec/schemas/minimalist/, and validates with openspec. Runs no code and sends no telemetry.',
    homepage: 'https://github.com/intent-driven-dev/openspec-schemas',
    installCommand:
      'git fetch --depth 1 https://github.com/intent-driven-dev/openspec-schemas 866b16332821ff98e97a8421d68e5db3fd1faa0b && verify SHA-256 manifest && copy to openspec/schemas/minimalist && openspec schema validate minimalist --json',
    removeCommand:
      'Remove receipt-verified files from openspec/schemas/minimalist/ (blocked while an open change uses minimalist)',
  },
  {
    id: 'openspec-schema-intent-driven',
    name: 'Plan with decisions (intent-driven schema)',
    ecosystem: 'openspec',
    kind: 'installable',
    level: 'basic',
    pinnedVersion: 'commit 866b163',
    summary: 'OpenSpec workflow that adds an architecture decision record (ADR) alongside proposal, specs, design and tasks.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope:
      'Fetches commit 866b163 from github.com during install only. Verifies file checksums, copies files into openspec/schemas/intent-driven/, and validates with openspec. Runs no code and sends no telemetry.',
    homepage: 'https://github.com/intent-driven-dev/openspec-schemas',
    installCommand:
      'git fetch --depth 1 https://github.com/intent-driven-dev/openspec-schemas 866b16332821ff98e97a8421d68e5db3fd1faa0b && verify SHA-256 manifest && copy to openspec/schemas/intent-driven && openspec schema validate intent-driven --json',
    removeCommand:
      'Remove receipt-verified files from openspec/schemas/intent-driven/ (blocked while an open change uses intent-driven)',
    limits: 'Lists optional companion skills in skills.txt; BeadSpec+ does not install them.',
  },
  {
    id: 'openspec-preset',
    name: 'OpenSpec team presets',
    ecosystem: 'openspec',
    kind: 'installable',
    level: 'advanced',
    pinnedVersion: 'OpenSpec >=2.4.0',
    summary: 'Links planning rules that your team keeps in a Git repository at one pinned commit.',
    licence: 'MIT (OpenSpec); preset keeps its own licence',
    lastVerified: '2026-12-23',
    accessScope:
      'Uses your existing Git credentials to read the preset repository. Edits openspec/config.yaml and validates with openspec list --json. OpenSpec runs no code from the preset, but coding agents follow its instructions.',
    homepage: 'https://github.com/Fission-AI/OpenSpec/blob/main/docs-lab/customize/presets.md',
    installCommand:
      'Add pinned commit entry under presets in openspec/config.yaml && openspec list --json (restores file if validation fails)',
    removeCommand:
      'Remove matching preset entry from openspec/config.yaml (blocked while an open change uses this preset)',
    limits: 'Inspect preset files before linking: auto lifecycle actions run without a prompt.',
  },
  {
    id: 'openspec-guard',
    name: 'OpenSpec Guard',
    ecosystem: 'openspec',
    kind: 'installable',
    level: 'advanced',
    pinnedVersion: '0.3.0',
    summary: 'Checks which OpenSpec scenarios have a matching Vitest or Jest test title.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope:
      'Contacts registry.npmjs.org during install only using npm ci --ignore-scripts from a pinned lockfile in a private tool folder. Reads openspec/specs/ and test files; writes nothing to the project. No telemetry found in source.',
    homepage: 'https://github.com/guillaume-flambard/spec-guard',
    installCommand:
      'npm ci --prefix <toolDir> --ignore-scripts --omit=dev --no-audit --no-fund --registry=https://registry.npmjs.org/',
    removeCommand: 'Remove the private openspec-guard tool folder',
    limits:
      'Vitest and Jest only. A match means a test title matches the scenario, not that the test passed.',
  },
  {
    id: 'stringer',
    name: 'stringer',
    ecosystem: 'beads',
    kind: 'installable',
    level: 'basic',
    pinnedVersion: '1.11.4',
    summary: 'Scans source files and Git history for TODO comments and code hot spots as issue drafts.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope:
      'Downloads the pinned v1.11.4 release archive from github.com with SHA-256 verification. Reads source files and Git history; writes .stringer/. BeadSpec+ excludes vuln, dephealth and github network collectors when scanning.',
    homepage: 'https://github.com/davetashner/stringer',
    installCommand:
      'Download stringer v1.11.4 release archive, verify SHA-256 checksum, and extract binary into <toolDir>',
    removeCommand:
      'Remove the private stringer tool folder (project .stringer/ folder stays unless removed manually)',
    limits: 'Maintained primarily by one author.',
  },
  {
    id: 'beads-agent-setup',
    name: 'Beads for coding agents (bd setup)',
    ecosystem: 'beads',
    kind: 'installable',
    level: 'basic',
    pinnedVersion: 'bundled with bd >=1.4.0',
    summary: 'Configures Claude Code, Codex or OpenCode to read and update Beads issues in this project.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope:
      'Runs locally with no network access. Writes project agent files (.claude/settings.json, CLAUDE.md or AGENTS.md). Hooks run bd prime when an agent session starts; bd telemetry follows your bd settings.',
    homepage: 'https://github.com/gastownhall/beads',
    installCommand: 'bd setup claude',
    removeCommand: 'bd setup claude --remove',
    limits: 'Codex and OpenCode share AGENTS.md; removing one can leave the other marked stale.',
  },
  {
    id: 'gitnexus-agent-mcp',
    name: 'GitNexus for coding agents (MCP)',
    ecosystem: 'gitnexus',
    kind: 'installable',
    level: 'advanced',
    pinnedVersion: 'bundled with gitnexus >=1.6.12',
    summary: 'Adds a read-only project MCP entry so coding agents can inspect what a code change affects.',
    licence: 'PolyForm-Noncommercial-1.0.0',
    licenceNotice:
      'PolyForm Noncommercial 1.0.0: free for non-commercial use only. Commercial use requires a separate licence from the GitNexus makers.',
    lastVerified: '2026-12-23',
    accessScope:
      'Reads the project .gitnexus/ index and writes one entry into the agent project MCP file with GITNEXUS_MCP_READ_ONLY=1, GITNEXUS_MCP_ALLOWED_REPOS=<repo>, and GITNEXUS_NO_UPDATE_NOTIFIER=1. Does not run global gitnexus setup.',
    homepage: 'https://github.com/abhigyanpatwari/GitNexus',
    installCommand:
      'Add project MCP entry "gitnexus" running ["gitnexus", "mcp"] with GITNEXUS_MCP_READ_ONLY=1 GITNEXUS_NO_UPDATE_NOTIFIER=1',
    removeCommand: 'Remove receipt-owned "gitnexus" entry from the agent project MCP file',
    limits: 'Uses extra tokens per agent session; commercial teams should review OpenLore (MIT) instead.',
  },

  // ── Link-only entries (12) ────────────────────────────────────────────────
  {
    id: 'spek',
    name: 'spek',
    ecosystem: 'openspec',
    kind: 'link_only',
    summary: 'OpenSpec panel inside VS Code and JetBrains editors.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Runs inside your editor only. BeadSpec+ does not install or call it.',
    homepage: 'https://github.com/spekhq/spek',
    linkOnlyReason: 'Editor extension; install it from your editor marketplace.',
  },
  {
    id: 'intellij-openspec',
    name: 'OpenSpec for JetBrains',
    ecosystem: 'openspec',
    kind: 'link_only',
    summary: 'Edit and validate OpenSpec changes inside JetBrains IDEs.',
    licence: 'Apache-2.0',
    lastVerified: '2026-12-23',
    accessScope: 'Runs inside JetBrains IDEs only. BeadSpec+ does not install or call it.',
    homepage: 'https://github.com/johnnyblabs/intellij-openspec',
    linkOnlyReason: 'JetBrains plugin; managed inside the IDE.',
  },
  {
    id: 'opencode-openspec',
    name: 'OpenSpec panel for OpenCode',
    ecosystem: 'openspec',
    kind: 'link_only',
    summary: 'Shows OpenSpec changes beside an OpenCode session.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Runs inside OpenCode only. BeadSpec+ does not install or call it.',
    homepage: 'https://github.com/vladislavlad/opencode-openspec-plugin',
    linkOnlyReason: 'Works only inside OpenCode.',
  },
  {
    id: 'openspec-playwright',
    name: 'OpenSpec + Playwright',
    ecosystem: 'openspec',
    kind: 'link_only',
    summary: 'Lets a coding agent generate Playwright browser tests from an OpenSpec change.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Adds multiple agent prompts and test scaffolding files in your repository.',
    homepage: 'https://github.com/wxhou/openspec-playwright',
    linkOnlyReason: 'Adds many files and drives an agent; review the repository before adopting.',
  },
  {
    id: 'openspec-schema-egm',
    name: 'Elephant-Goldfish review schema',
    ecosystem: 'openspec',
    kind: 'link_only',
    summary: 'OpenSpec review schema where fresh agents inspect a plan before work starts.',
    licence: 'Apache-2.0',
    lastVerified: '2026-12-23',
    accessScope: 'Requires a specific version of an external helper program alongside the schema.',
    homepage: 'https://github.com/lutfi-zain/openspec-schema-egm',
    linkOnlyReason: 'Young project requiring a specific version of a second program.',
  },
  {
    id: 'superpowers-bridge',
    name: 'Superpowers bridge',
    ecosystem: 'openspec',
    kind: 'link_only',
    summary: 'Connects Superpowers agent skills to OpenSpec change execution.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Requires Superpowers skills installed in each coding agent.',
    homepage: 'https://github.com/JiangWay/openspec-schemas',
    linkOnlyReason: 'Requires Superpowers in each agent; the Gas City pack covers team setups.',
  },
  {
    id: 'openlore',
    name: 'OpenLore',
    ecosystem: 'gitnexus',
    kind: 'link_only',
    summary: 'MIT-licensed code map for coding agents, free for commercial and non-commercial use.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Standalone code indexing engine outside BeadSpec+.',
    homepage: 'https://github.com/clay-good/OpenLore',
    linkOnlyReason: 'Separate indexing engine offered as an MIT alternative to GitNexus.',
  },
  {
    id: 'slack-mini',
    name: 'Slack for Gas City (slack-mini)',
    ecosystem: 'gascity',
    kind: 'link_only',
    summary: 'Talk to a Gas City mayor from Slack.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope:
      'Requires a Slack app, bot tokens and Go. Prefer Socket Mode; HTTP mode listens on all network interfaces.',
    homepage: 'https://github.com/gastownhall/gascity-packs/tree/main/slack-mini',
    linkOnlyReason: 'Requires external Slack app credentials and Go toolchain setup.',
  },
  {
    id: 'decisions-pack',
    name: 'Decision register pack',
    ecosystem: 'gascity',
    kind: 'link_only',
    summary: 'Gas City pack for coding agents to record project decisions.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Managed through Gas City packs (`gc import`). No Windows binary is published.',
    homepage: 'https://github.com/memento-engineering/decisions',
    linkOnlyReason: 'Small project without a Windows binary; manage via Gas City packs.',
  },
  {
    id: 'gc-toolkit',
    name: 'gc-toolkit',
    ecosystem: 'gascity',
    kind: 'link_only',
    summary: 'Alternative Gas City agent team pack with automated workflows.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Replaces default Gas City agents and can merge pull requests when enabled.',
    homepage: 'https://github.com/zookanalytics/gc-toolkit',
    linkOnlyReason: 'Replaces default agents and can merge pull requests; review carefully first.',
  },
  {
    id: 'rex-gascity',
    name: 'Gas City in Rex',
    ecosystem: 'gascity',
    kind: 'link_only',
    summary: 'Shows Gas City agents as terminal panes inside Rex.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Runs inside Rex and downloads a helper binary on first use.',
    homepage: 'https://github.com/docbobo/rex-gascity',
    linkOnlyReason: 'Only for Rex users; downloads a program on first run.',
  },
  {
    id: 'paseo-gas-city',
    name: 'Gas City in Paseo',
    ecosystem: 'gascity',
    kind: 'link_only',
    summary: 'Watch and steer a Gas City from Paseo.',
    licence: 'MIT',
    lastVerified: '2026-12-23',
    accessScope: 'Runs as a plugin inside Paseo.',
    homepage: 'https://github.com/omercnet/paseo-plugins',
    linkOnlyReason: 'Managed inside Paseo.',
  },
] as const

export function filterExtensions(
  entries: readonly ExtensionEntry[],
  ecosystem: ExtensionEcosystem | 'all',
  query = '',
): ExtensionEntry[] {
  const needle = query.trim().toLowerCase()
  return entries.filter(entry => {
    if (ecosystem !== 'all' && entry.ecosystem !== ecosystem) return false
    if (!needle) return true
    const haystack = `${entry.name} ${entry.id} ${entry.summary} ${entry.licence} ${entry.accessScope}`.toLowerCase()
    return haystack.includes(needle)
  })
}
