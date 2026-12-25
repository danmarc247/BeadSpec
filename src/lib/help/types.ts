import type { ShortcutId } from '../shortcuts'

/** Who reads the help. It is the role chosen in Settings. */
export type HelpAudience = 'manager' | 'developer'

/** One text for both readers, or two complete ones. Markdown. */
export type Wording = string | { readonly manager: string; readonly developer: string }

/** The switch in Settings a product belongs to. `null` is always on. */
export type HelpModule = 'openspec' | 'gascity' | 'git' | null

export type ProductId = 'beadspec' | 'beads' | 'openspec' | 'gas-city' | 'gitnexus'

export interface HelpCommand {
  /** As typed in a terminal. `<like this>` is a placeholder. */
  readonly command: string
  readonly does: string
  /** What it changes, or null when it only reads. */
  readonly changes: string | null
}

export interface HelpTopic {
  /** `product.name`. Links and `openHelp` use it. */
  readonly id: string
  readonly kind: 'explain' | 'task' | 'error'
  readonly title: string
  readonly text: Wording
  /** Other words people type, and words of error messages. */
  readonly keywords?: readonly string[]
  /** Ids of topics to read next. */
  readonly related?: readonly string[]
  readonly shortcuts?: readonly ShortcutId[]
  /** A button that starts what the text describes. */
  readonly opens?: 'setup' | 'add-project' | 'tracker-guide' | 'session-search'
  /** Shown to developers only. */
  readonly commands?: readonly HelpCommand[]
  /** The official page. Defaults to the source of the product. */
  readonly source?: HelpSource
}

export interface HelpSource { readonly label: string; readonly url: string }

export interface HelpTerm {
  readonly id: string
  readonly term: string
  readonly also?: readonly string[]
  readonly meaning: Wording
}

export interface ProductHelp {
  readonly id: ProductId
  readonly name: string
  readonly summary: Wording
  readonly module: HelpModule
  /** Never shown to managers: it is about code. */
  readonly developerOnly?: boolean
  /** The version the texts were checked against, and when. `null` for BeadSpec+ itself. */
  readonly checked: { readonly version: string | null; readonly date: string }
  readonly licence: string
  readonly source: HelpSource
  readonly topics: readonly HelpTopic[]
  readonly terms: readonly HelpTerm[]
}

export function wordingFor(text: Wording, audience: HelpAudience): string {
  return typeof text === 'string' ? text : text[audience]
}
