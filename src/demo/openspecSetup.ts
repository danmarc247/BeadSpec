import type { OpenSpecSetup } from '../bindings'

/** Answers of the OpenSpec command that the interface reads itself. */
export const OPENSPEC_REPORTS: Record<string, unknown> = {
  'config list': { featureFlags: {}, profile: 'core', delivery: 'skills', skillsScope: 'project' },
  'store list': { stores: [{ id: 'fleet-plans', root: '/Users/maya/fleet-plans' }] },
}

/** Skills of version 2 for Claude Code, and commands that version 0 left behind. */
export const openSpecSetup = (has_folder: boolean): OpenSpecSetup => ({
  has_folder,
  project: has_folder ? [{ tool: 'claude', name: 'Claude Code', folder: '.claude/skills', version: null }, { tool: 'codex', name: 'Codex', folder: '.agents/skills', version: null }] : [],
  computer: [{ tool: 'agents', name: 'Other tools that read .agents/skills', folder: '.agents/skills', version: '2.4.1' }],
  changes: [{ path: '.claude/commands/openspec/apply.md', action: 'delete' }, { path: 'AGENTS.md', action: 'update' }],
  problem: null,
})
