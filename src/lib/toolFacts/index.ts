import { wordingFor, type HelpAudience, type Wording } from '../help/types'
import { TOOLS } from './tools'
import type { Setup } from './togetherTypes'
import type { ToolFacts, ToolId } from './types'

export { TOOL_SITES, TOOLS, TOOLS_CHECKED } from './tools'
export { GAPS } from './gaps'
export * from './together'
export type * from './types'
export type * from './togetherTypes'

const BY_ID = Object.fromEntries(TOOLS.map(tool => [tool.id, tool])) as Record<ToolId, ToolFacts>

/** `toolFacts('beads').summary` */
export const toolFacts = (id: ToolId): ToolFacts => BY_ID[id]

/** Leaves out what is about code when a manager reads. */
export const forReader = <T extends { readonly developerOnly?: boolean }>(entries: readonly T[], audience: HelpAudience): readonly T[] =>
  audience === 'manager' ? entries.filter(entry => !entry.developerOnly) : entries

/** A text of the example, for one reader and one combination of tools. */
export const storyText = (text: Wording, audience: HelpAudience, setup: Setup): string => wordingFor(text, audience).split('{issue}').join(setup.issue)

/** "What is Beads?" for the help, in both wordings. */
export function aboutTool(id: ToolId): Wording {
  const { summary, stores, details: { use, limits } } = BY_ID[id]
  const about = (audience: HelpAudience) => {
    const read = (text: Wording) => wordingFor(text, audience)
    return `${read(summary)}\n\n${read(use)}\n\n- **What it stores:** ${read(stores)}\n- **What it does not do:** ${read(limits)}`
  }
  return { manager: about('manager'), developer: about('developer') }
}
