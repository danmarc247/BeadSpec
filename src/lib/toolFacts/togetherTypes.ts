import type { Wording } from '../help/types'

/** The combinations of tools that the example is told for. */
export type SetupId = 'beads' | 'openspec' | 'gas-city'

export interface Setup {
  readonly id: SetupId
  readonly name: string
  /** ID of the issue in the example. Texts write it as `{issue}`. */
  readonly issue: string
  readonly fits: Wording
}

/** The places where a fact can be kept. */
export type Keeper = 'beads' | 'openspec' | 'code' | 'nobody'

export interface StoryStep {
  readonly id: string
  readonly setups: readonly SetupId[]
  readonly title: Wording
  readonly text: Wording
  /** Where to look when two places disagree. */
  readonly truth: { readonly keeper: Keeper; readonly text: Wording }
  /** What gets from one tool into another in this step, and how. */
  readonly passed: { readonly how: 'copied' | 'linked' | 'nothing'; readonly text: Wording }
}

export interface Gap {
  readonly id: string
  readonly developerOnly?: boolean
  readonly title: Wording
  readonly text: Wording
}

type PicturePart = { readonly name: Wording; readonly question: Wording }

export interface Picture extends Record<'openspec' | 'beads' | 'code', PicturePart>, Record<'import' | 'tick' | 'link' | 'beadspec', Wording> {
  readonly workers: Record<SetupId, Wording>
}
