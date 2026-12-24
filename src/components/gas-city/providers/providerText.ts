import type { CityProvider, ProviderOption } from '../../../bindings'

/** The words of the providers for a mode in which the agent never asks. */
const NEVER_ASKS = /bypass|full.?auto|unrestricted|yolo/i

/** What to know before an agent starts with this value, or null. */
export function permissionWarning({ key, choices }: ProviderOption, value: string): string | null {
  if (key === 'mcp_approval') return value === 'approve' ? 'The agent uses every connected MCP server without asking.' : null
  const label = choices.find(choice => choice.value === value)?.label ?? ''
  if (key !== 'permission_mode' || !NEVER_ASKS.test(`${value} ${label}`)) return null
  return /sandbox/i.test(label)
    ? 'The agent never asks. A sandbox limits what it can change.'
    : 'The agent changes files and runs commands without asking, with your rights on this computer.'
}

export const providerOf = (providers: readonly CityProvider[], name: string | null) =>
  providers.find(provider => provider.name === name || provider.display_name === name)

export const costs = (provider: string | null | undefined) =>
  `This uses your ${provider ? `${provider} account` : 'account at the model provider'} and can cost money.`
