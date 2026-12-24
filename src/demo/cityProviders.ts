import type { CityProvider, ProviderCheck, ProviderOption } from '../bindings'

const option = (key: string, label: string, value: string, choices: Record<string, string>): ProviderOption =>
  ({ key, label, value, choices: Object.entries(choices).map(([choice, text]) => ({ value: choice, label: text })) })
const EFFORT = { '': 'Default', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max' }

/** The providers of the invented city, with settings that Gas City 1.5.3 offers. */
export const PROVIDERS: CityProvider[] = [
  {
    name: 'claude', display_name: 'Claude Code', builtin: true, in_city: true,
    options: [
      option('permission_mode', 'Permission Mode', 'unrestricted', { 'auto-edit': 'Edit automatically', plan: 'Plan mode', unrestricted: 'Bypass permissions' }),
      option('effort', 'Effort', 'max', EFFORT),
      option('model', 'Model', 'opus', { '': 'Default', opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku' }),
    ],
  },
  {
    name: 'codex', display_name: 'Codex', builtin: true, in_city: false,
    options: [
      option('permission_mode', 'Approval Policy', 'auto-edit', { suggest: 'Suggest (ask for approval)', 'auto-edit': 'Full auto (sandboxed)', unrestricted: 'Bypass all (no sandbox)' }),
      option('effort', 'Effort', 'xhigh', EFFORT),
      option('model', 'Model', '', { '': 'Default', 'gpt-5.5': 'GPT-5.5' }),
    ],
  },
]

export const CHECKS: ProviderCheck[] = [
  { name: 'claude', display_name: 'Claude Code', state: 'ready', detail: null, sign_in: 'claude auth login' },
  { name: 'codex', display_name: 'Codex', state: 'needs_sign_in', detail: null, sign_in: 'codex login' },
]
