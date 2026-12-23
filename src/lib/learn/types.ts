import type { HelpCommand, TopicId, Wording } from '../help'
import type { HelpAudience } from '../help/types'
import type { ToolId } from '../toolFacts'
import type { Goal, Place, SampleChange, SampleOptions } from './sample'

// Introductions are data. They show the real app on the sample project Harbor, step by step.
// How to write one: docs-site/contributing/introductions.md.

export interface Step {
  readonly id: string
  readonly title: Wording
  /** One idea: what the reader sees there and why it matters. */
  readonly text: Wording
  /** One thing to do in the sample. */
  readonly task: Wording
  /** Shown when it is done: what there is to see now. */
  readonly done: Wording
  readonly place: Place
  /** Must not be met before the reader acts. */
  readonly goal: Goal
  /** How the sample differs from its start, so that every step can be opened on its own. */
  readonly changes?: readonly SampleChange[]
  /** Only for developers. */
  readonly commands?: readonly HelpCommand[]
  /** Where the help says more. */
  readonly topic: TopicId
  readonly audience?: HelpAudience
}

export interface Introduction {
  readonly id: IntroductionId
  readonly tool: ToolId
  readonly title: Wording
  /** What the reader can do afterwards. */
  readonly about: Wording
  /** Never shown to managers: it is about code. */
  readonly developerOnly?: boolean
  /** Said next to the sample, when its data could be taken for a running tool. */
  readonly sample?: string
  /** The sample has this tracker connected. Others do not show one. */
  readonly tracker?: SampleOptions['tracker']
  /** The last one is the check: the reader finds the place without help. */
  readonly steps: readonly Step[]
}

export type IntroductionId = 'beads' | 'openspec' | 'gitnexus' | 'gas-city' | 'trackers' | 'agents'
