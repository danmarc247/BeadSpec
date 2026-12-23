import type { HelpAudience } from '../help'
import { forReader } from '../toolFacts'
import { agents } from './content/agents'
import { beads } from './content/beads'
import { gasCity } from './content/gasCity'
import { gitnexus } from './content/gitnexus'
import { openspec } from './content/openspec'
import { trackers } from './content/trackers'
import type { Introduction, IntroductionId, Step } from './types'

export type { Introduction, IntroductionId, Step } from './types'

/** In the order in which they are best read. */
export const INTRODUCTIONS: readonly Introduction[] = [beads, openspec, agents, gitnexus, gasCity, trackers]

export const introductionsFor = (audience: HelpAudience) => forReader(INTRODUCTIONS, audience)

export const introduction = (id: IntroductionId): Introduction => INTRODUCTIONS.find(entry => entry.id === id)!

export const stepsFor = ({ steps }: Introduction, audience: HelpAudience): readonly Step[] =>
  steps.filter(step => step.audience === undefined || step.audience === audience)
