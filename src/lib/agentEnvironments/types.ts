import type { AgentApp } from '../../bindings'

export const ENVIRONMENT_IDS = ['herdr', 'openchamber', 't3code', 'paseo', 'rex', 'paradev', 'orca'] as const
export type EnvironmentId = (typeof ENVIRONMENT_IDS)[number]

/** Every product answers every one of these, in this order. */
export const TOPICS = [
  { id: 'beads', label: 'Beads' },
  { id: 'openspec', label: 'OpenSpec' },
  { id: 'gitnexus', label: 'GitNexus' },
  { id: 'gascity_runs', label: 'Gas City runs its agents in this tool' },
  { id: 'gascity_shown', label: 'This tool shows and controls Gas City' },
  { id: 'mcp', label: 'BeadSpec+’s MCP server' },
  { id: 'wsl', label: 'Projects inside WSL' },
] as const
export type TopicId = (typeof TOPICS)[number]['id']

export type Support = 'works' | 'limits' | 'no' | 'unchecked'

/** What a statement rests on. None of them was tried in a running copy of the tool. */
export type Basis =
  /** The makers write it in their documentation. */
  | 'docs'
  /** It is in the source code, a release or an issue. */
  | 'source'
  /** Our conclusion from the docs or source that the links name. */
  | 'conclusion'

export interface SourceLink {
  label: string
  url: string
}

export interface Claim {
  support: Support
  /** One plain sentence or two. */
  reason: string
  basis: Basis
  sources: readonly SourceLink[]
}

export interface SetupStep {
  text: string
  /** Text to copy, each with the place it is for. */
  commands?: readonly { where: string; text: string }[]
}

/** Work that people other than the makers of the tool or BeadSpec+ did. */
export interface AddOn {
  name: string
  author: string
  url: string
  /** Null when its repository has none. Then nobody may reuse it without asking. */
  license: string | null
  /** Date or month of the last change that we saw. */
  lastActivity: string
  what: string
  writes: string
}

/** Herdr has two of these, every other tool one. */
export interface Product {
  app: AgentApp
  name: string
  version: string
  setup: readonly SetupStep[]
  support: Record<TopicId, Claim>
  addOns: readonly AddOn[]
  /** What the makers of the tool say about them. */
  addOnsNote?: string
}

export interface Environment {
  id: EnvironmentId
  name: string
  homepage: string
  /** Then the statements rest on its docs and on the source of add-ons. */
  closedSource?: true
  license: string
  platforms: string
  /** How the connection to BeadSpec+ works. */
  connection: string
  /** When setting up an agent once is enough. */
  agentSetup: string
  /** And when it is not. */
  agentExceptions: readonly string[]
  goodToKnow: readonly string[]
  /** What "Open in" does, or why there is none. */
  open: string
  products: readonly [Product, ...Product[]]
}
