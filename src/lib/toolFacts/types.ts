import type { Wording } from '../help/types'

export type ToolId =
  | 'beads' | 'openspec' | 'agents' | 'gas-city' | 'gitnexus' | 'ruflo' | 'cass' | 'trackers' | 'environments' | 'beadspec' | 'mcp'

/** Markdown with bold and code only. Managers never see backticks. */
export interface ToolFacts {
  readonly id: ToolId
  readonly name: Wording
  /** Never shown to managers: it is about code. */
  readonly developerOnly?: boolean
  readonly needed: boolean
  /** One line: what it does. */
  readonly summary: Wording
  /** What it stores, and where. */
  readonly stores: Wording
  /** What installing it and setting it up changes, on the computer and in the project. */
  readonly changes?: Wording
  /** The makers' own page. */
  readonly site?: { readonly label: string; readonly url: string }
  readonly details: {
    /** What you do with it day to day. */
    readonly use: Wording
    /** From Harbor, the sample project. */
    readonly example: Wording
    /** What it does not do, although one might expect it. */
    readonly limits: Wording
    readonly need: Wording
    /** The first thing to do if it is not there. */
    readonly missing: Wording
  }
}
