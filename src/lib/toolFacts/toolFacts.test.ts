import { describe, expect, it } from 'vitest'
import { commandsIn, problemWith } from '../help/__fixtures__/recordedCli'
import { wordingFor, type HelpAudience, type Wording } from '../help/types'
import { docsPage } from './docsPage'
import { CODE_WORDS } from './managerWords'
import {
  aboutTool, forReader, GAPS, INTRO, PICTURE, SETUPS, STEPS, STORY, storyText, toolFacts, TOOLS, TOOLS_CHECKED, type ToolFacts,
} from './index'

const AUDIENCES: readonly HelpAudience[] = ['manager', 'developer']
const tools: readonly ToolFacts[] = TOOLS

/** Everything one reader sees, with a name for the messages of this test. */
function textsFor(audience: HelpAudience): [string, string][] {
  const read = (name: string, ...texts: Wording[]): [string, string][] => texts.map(text => [name, wordingFor(text, audience)])
  return [
    ...read('page', INTRO, STORY, TOOLS_CHECKED),
    ...forReader(tools, audience).flatMap(tool => read(tool.id, tool.name, tool.summary, tool.stores, ...Object.values(tool.details))),
    ...SETUPS.flatMap(setup => read(setup.id, setup.name, setup.fits)),
    ...STEPS.flatMap(step => read(step.id, step.title, step.text, step.truth.text, step.passed.text)),
    ...read('picture', PICTURE.import, PICTURE.tick, PICTURE.link, PICTURE.beadspec, ...Object.values(PICTURE.workers),
      ...[PICTURE.openspec, PICTURE.beads, PICTURE.code].flatMap(part => [part.name, part.question])),
    ...forReader(GAPS, audience).flatMap(gap => read(gap.id, gap.title, gap.text)),
  ]
}

const sentences = (text: string) => text.split(/(?<=[.!?”])\s+(?=[A-Z“`*])/).length

describe('the facts about the tools', () => {
  it('have every tool once', () => {
    expect(tools.map(tool => tool.id)).toEqual(['beads', 'openspec', 'agents', 'gas-city', 'gitnexus', 'ruflo', 'cass', 'trackers', 'environments', 'beadspec', 'mcp'])
    expect(toolFacts('beads')).toBe(TOOLS[0])
  })

  it.each(AUDIENCES)('are complete and brief for a %s', audience => {
    for (const [name, text] of textsFor(audience)) {
      expect(text.trim(), name).not.toBe('')
      expect(sentences(text), `${name}: ${text}`).toBeLessThanOrEqual(5)
    }
    for (const { id, summary } of tools) {
      const line = wordingFor(summary, audience)
      expect(line.length, `${id}: ${line}`).toBeLessThan(125)
      expect(line, id).toMatch(/\.$/)
    }
  })

  it('keep code and commands away from managers', () => {
    expect(textsFor('manager').filter(([, text]) => CODE_WORDS.test(text) || text.includes('`'))).toEqual([])
    expect(forReader(tools, 'manager').map(tool => tool.id)).not.toContain('gitnexus')
  })

  it('use no advertising', () => {
    const slogans = /seamless|powerful|unlock|effortless|supercharge|leverage|robust|blazing|game.?chang|next.level|single source of truth|empower|streamline/i
    expect(AUDIENCES.flatMap(textsFor).filter(([, text]) => slogans.test(text))).toEqual([])
  })

  it('show only commands that the recorded tools have', () => {
    const commands = textsFor('developer').flatMap(([, text]) => commandsIn(text))
    expect(commands.length).toBeGreaterThan(15)
    expect(commands.map(problemWith).filter(Boolean)).toEqual([])
  })

  it('tell the whole story in every setup', () => {
    for (const setup of SETUPS) {
      const steps = STEPS.filter(step => step.setups.includes(setup.id))
      expect(steps.length, setup.id).toBeGreaterThanOrEqual(4)
      expect(steps.some(step => step.id === 'code'), setup.id).toBe(true)
      expect(steps.some(step => step.truth.keeper === 'openspec'), setup.id).toBe(setup.id !== 'beads')
      // An imported issue belongs to the epic of its plan, so its ID has a dot.
      expect(setup.issue.includes('.'), setup.id).toBe(setup.id !== 'beads')
      for (const step of steps) for (const audience of AUDIENCES) expect(storyText(step.text, audience, setup)).not.toContain('{')
    }
  })

  it('say at each arrow whether somebody has to do it', () => {
    for (const arrow of [PICTURE.import, PICTURE.tick, PICTURE.link]) for (const audience of AUDIENCES) {
      expect(wordingFor(arrow, audience)).toMatch(/^\*\*(By hand|Automatic)/)
    }
  })

  it('make one answer for the help', () => {
    const about = aboutTool('beads')
    for (const audience of AUDIENCES) for (const part of [toolFacts('beads').summary, toolFacts('beads').stores]) {
      expect(wordingFor(about, audience)).toContain(wordingFor(part, audience))
    }
  })

  // After a change of the texts, run this file with -u.
  it('are the same in the user docs', async () => {
    await expect(docsPage()).toMatchFileSnapshot('../../../docs-site/guide/how-the-tools-fit.md')
  })
})
