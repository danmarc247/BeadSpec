import { wordingFor, type Wording } from '../help/types'
import { GAPS, INTRO, PICTURE, SETUPS, STEPS, STORY, storyText, TOOLS, TOOLS_CHECKED, type ToolFacts } from './index'

const text = (wording: Wording) => wordingFor(wording, 'developer')

/** The page of the user docs, made from the same texts as the Learn page. */
export function docsPage(): string {
  return [
    '<!-- Made from src/lib/toolFacts/. Change it there, then run: bunx vitest run src/lib/toolFacts -u -->',
    '', '# What each tool does and how they work together',
    '', text(INTRO),
    '', 'The same page is in BeadSpec+ under **Learn**, where project managers get their own wording.',
    '', '## What each tool does',
    '', '| Tool | What it does | What it stores, and where |', '|---|---|---|',
    ...TOOLS.map(tool => `| ${text(tool.name)} | ${text(tool.summary)} | ${text(tool.stores)} |`),
    ...TOOLS.flatMap(({ name, details, changes, site }: ToolFacts) => [
      '', `### ${text(name)}`, '', text(details.use), '',
      `- **Example:** ${text(details.example)}`,
      `- **What it does not do:** ${text(details.limits)}`,
      ...(changes ? [`- **What it changes:** ${text(changes)}`] : []),
      `- **Do you need it?** ${text(details.need)}`,
      `- **If it is missing:** ${text(details.missing)}`,
      ...(site ? [`- **Website:** [${site.label}](${site.url})`] : []),
    ]),
    '', '## How they work together', '', text(STORY),
    ...SETUPS.flatMap(setup => [
      '', `### ${setup.name}`, '', `${text(setup.fits)} ${text(PICTURE.workers[setup.id])}`, '',
      '| Step | What happens | Where to check | What is copied or linked |', '|---|---|---|---|',
      ...STEPS.filter(step => step.setups.includes(setup.id)).map((step, index) => {
        const cells = [step.title, step.text, step.truth.text, step.passed.text].map(cell => storyText(cell, 'developer', setup))
        return `| ${index + 1}. ${cells.join(' | ')} |`
      }),
    ]),
    '', '## What does not happen automatically',
    ...GAPS.flatMap(gap => ['', `**${text(gap.title)}.** ${text(gap.text)}`]),
    '', text(TOOLS_CHECKED), '',
  ].join('\n')
}
