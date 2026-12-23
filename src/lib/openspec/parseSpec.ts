/**
 * Reads OpenSpec Markdown: requirements, their examples and delta operations, with
 * the lines they came from.
 *
 * `openspec show --json` is not enough for a review. It has no line numbers and leaves
 * out code blocks, `**Label**:` lines, empty scenarios and the reason of a removal.
 * This reader keeps those and otherwise follows the rules of the OpenSpec CLI (2.4):
 * section names ignore case, repeated sections add up, fenced code and frontmatter are
 * not structure, and every `####` heading is a scenario.
 */

/** Zero-based line numbers. `end` is not included. */
export interface LineRange { start: number; end: number }

export type StepKeyword = 'given' | 'when' | 'then' | 'and' | 'but'

/** One line of an example. `keyword` is null for text that is not a step. */
export interface ScenarioLine { keyword: StepKeyword | null; text: string }

export interface Scenario {
  name: string
  lines: ScenarioLine[]
  range: LineRange
}

export interface Requirement {
  name: string
  /** Markdown between the heading and the first example. */
  rule: string
  scenarios: Scenario[]
  /** The whole block as written, heading included, with `\n` line ends. */
  text: string
  range: LineRange
}

export type DeltaOperation = 'added' | 'modified' | 'removed' | 'renamed'

export interface DeltaRequirement extends Requirement {
  operation: DeltaOperation
  /** The name in the main spec, when this change also renames the requirement. */
  renamedFrom: string | null
}

/** Something in the file that OpenSpec will ignore or refuse. */
export interface SpecProblem { line: number; message: string }

export interface DeltaSpec {
  purpose: string
  requirements: DeltaRequirement[]
  problems: SpecProblem[]
}

export interface MainRequirement extends Requirement {
  /** False when it is not under `## Requirements`, where the OpenSpec CLI does not see it. */
  recognised: boolean
}

export interface MainSpec {
  title: string
  purpose: string
  requirements: MainRequirement[]
}

const REQUIREMENT = /^###\s*Requirement:\s*(.+)\s*$/i
const SECTION = /^##\s+(.+)$/
const SCENARIO = /^####\s+/
const DELTA_SECTIONS: Record<string, DeltaOperation> = {
  'added requirements': 'added',
  'modified requirements': 'modified',
  'removed requirements': 'removed',
  'renamed requirements': 'renamed',
}

export function splitLines(text: string): string[] {
  return text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
}

/** `## Title ##` is the same heading as `## Title`, but `C#` keeps its sign. */
const headingText = (raw: string) => raw.replace(/[ \t]+#+[ \t]*$/, '').trim()

/** True for each line that belongs to a fenced code block, fences included. */
export function fenceMask(lines: string[]): boolean[] {
  let open: { mark: string; length: number } | null = null
  return lines.map(line => {
    const [, fence, rest] = /^\s*(`{3,}|~{3,})(.*)$/.exec(line) ?? []
    if (!open) {
      // A backtick after the fence means inline code, not a block.
      if (!fence || (fence[0] === '`' && rest.includes('`'))) return false
      open = { mark: fence[0], length: fence.length }
    } else if (fence && !rest.trim() && fence[0] === open.mark && fence.length >= open.length) {
      open = null
    }
    return true
  })
}

/** Index of the first line after a `---` block at the top of the file, or 0. */
function frontmatterEnd(lines: string[]): number {
  if (lines[0]?.trimEnd() !== '---') return 0
  const end = lines.findIndex((line, i) => i > 0 && line.trimEnd() === '---')
  const inside = lines.slice(1, end)
  if (end < 0 || inside.some(line => /^#{2,6}(\s|$)/.test(line))) return 0
  const first = inside.find(line => line.trim() && !line.trimStart().startsWith('#'))
  return first === undefined || /^("[^"]+"|'[^']+'|[\p{L}\p{N}_.-]+)\s*:(\s|$)/u.test(first) ? end + 1 : 0
}

/** The lines of a file. Headings inside code or frontmatter are not `structure`. */
interface Source { lines: string[]; structure: (index: number) => string }

function readSource(text: string): Source {
  const lines = splitLines(text)
  const skip = frontmatterEnd(lines)
  const mask = fenceMask(lines.map((line, i) => (i < skip ? '' : line)))
  return { lines, structure: i => (i < skip || mask[i] ? '' : lines[i]) }
}

interface Section { title: string; heading: number; start: number; end: number }

function sections({ lines, structure }: Source): Section[] {
  const found: Section[] = []
  for (let i = 0; i < lines.length; i++) {
    const title = SECTION.exec(structure(i))?.[1]
    if (title === undefined) continue
    if (found.length) found[found.length - 1].end = i
    found.push({ title: headingText(title), heading: i, start: i + 1, end: lines.length })
  }
  return found
}

/** Drops blank lines at the end of a range. */
function trimEnd(lines: string[], start: number, end: number): number {
  while (end > start && !lines[end - 1].trim()) end--
  return end
}

const KEYWORD = 'GIVEN|WHEN|THEN|AND|BUT'
/** Bold keywords count in any case. Plain ones must look like a keyword, not like prose. */
const BOLD_STEP = new RegExp(`^(?:\\*\\*|__)(${KEYWORD}):?(?:\\*\\*|__):?\\s*(.*)$`, 'i')
const PLAIN_STEP = new RegExp(`^(${KEYWORD}|Given|When|Then|And|But)\\b:?\\s+(.*)$`)
const INLINE_STEP = new RegExp(`\\s+(?=(?:\\*\\*|__)(?:${KEYWORD}):?(?:\\*\\*|__))`, 'i')

function parseScenarioLines(lines: string[]): ScenarioLine[] {
  const mask = fenceMask(lines)
  const result: ScenarioLine[] = []
  let afterBlank = false
  lines.forEach((line, i) => {
    if (!mask[i] && !line.trim()) {
      afterBlank = true
      return
    }
    const last = result[result.length - 1]
    const [, indent, bullet, body] = /^(\s*)([-*+]\s+|\d+[.)]\s+)?(.*)$/.exec(line)!
    if (!mask[i]) {
      const steps = body.split(INLINE_STEP).map(part => BOLD_STEP.exec(part) ?? PLAIN_STEP.exec(part))
      if (steps[0]) {
        for (const step of steps) {
          result.push({ keyword: step![1].toLowerCase() as StepKeyword, text: step![2].trim() })
        }
        afterBlank = false
        return
      }
    }
    // Wrapped text, nested lists and code stay with the line they belong to.
    const continues = last && (mask[i] || indent !== '' || (!bullet && !afterBlank))
    if (continues) last.text += `\n${last.keyword && !mask[i] ? line.trim() : line}`
    else result.push({ keyword: null, text: line.trimEnd() })
    afterBlank = false
  })
  return result
}

function parseBlock({ lines, structure }: Source, name: string, start: number, limit: number): Requirement {
  const end = trimEnd(lines, start + 1, limit)
  const headings: number[] = []
  for (let i = start + 1; i < end; i++) if (SCENARIO.test(structure(i))) headings.push(i)

  const scenarios = headings.map((heading, i): Scenario => {
    const scenarioEnd = trimEnd(lines, heading + 1, headings[i + 1] ?? end)
    return {
      name: headingText(lines[heading].replace(SCENARIO, '')).replace(/^Scenario:\s*/i, '').trim(),
      lines: parseScenarioLines(lines.slice(heading + 1, scenarioEnd)),
      range: { start: heading, end: scenarioEnd },
    }
  })
  return {
    name,
    rule: lines.slice(start + 1, headings[0] ?? end).join('\n').trim(),
    scenarios,
    text: lines.slice(start, end).join('\n'),
    range: { start, end },
  }
}

function sectionText(source: Source, title: string): string {
  const section = sections(source).find(s => s.title.toLowerCase() === title)
  return section ? source.lines.slice(section.start, section.end).join('\n').trim() : ''
}

const LISTED_REQUIREMENT = /^\s*[-*+]\s*`?###\s*Requirement:\s*(.+?)`?\s*$/
const RENAME = /^\s*[-*+]?\s*(FROM|TO):\s*`?###\s*Requirement:\s*(.+?)`?\s*$/

export function parseDeltaSpec(text: string): DeltaSpec {
  const source = readSource(text)
  const { lines, structure } = source
  const requirements: DeltaRequirement[] = []
  const renames: DeltaRequirement[] = []
  const problems: SpecProblem[] = []
  const all = sections(source)

  const strayRequirements = (start: number, end: number, where: string) => {
    for (let i = start; i < end; i++) {
      const name = REQUIREMENT.exec(structure(i))?.[1]
      if (name) {
        problems.push({
          line: i,
          message: `OpenSpec ignores “${headingText(name)}” because it is ${where}. Move it under ADDED, MODIFIED or REMOVED Requirements.`,
        })
      }
    }
  }
  strayRequirements(0, all[0]?.heading ?? lines.length, 'above the first section')

  for (const section of all) {
    const operation = DELTA_SECTIONS[section.title.toLowerCase()]
    if (!operation) {
      strayRequirements(section.start, section.end, `under “${section.title}”`)
      continue
    }
    if (operation === 'renamed') {
      readRenames(section)
      continue
    }

    const starts: Array<{ line: number; name: string; listed: boolean }> = []
    for (let i = section.start; i < section.end; i++) {
      const line = structure(i)
      const name = REQUIREMENT.exec(line)?.[1]
      const listed = operation === 'removed' ? LISTED_REQUIREMENT.exec(line)?.[1] : undefined
      if (name ?? listed) starts.push({ line: i, name: headingText((name ?? listed)!), listed: !name })
      else if (/^###\s+/.test(line)) {
        const heading = headingText(line.replace(/^###\s+/, ''))
        problems.push({ line: i, message: `“${heading}” is not read as a requirement. Write “### Requirement: ${heading}” if it is one.` })
      }
    }
    starts.forEach(({ line, name, listed }, i) => {
      const end = listed ? line + 1 : starts[i + 1]?.line ?? section.end
      requirements.push({ ...parseBlock(source, name, line, end), operation, renamedFrom: null })
    })
  }

  function readRenames(section: Section) {
    let from: { name: string; line: number } | null = null
    const unpaired = (side: string, line: number) =>
      problems.push({ line, message: `This rename has no matching ${side} line, so OpenSpec refuses it.` })
    for (let i = section.start; i < section.end; i++) {
      const [, side, rawName] = RENAME.exec(structure(i)) ?? []
      if (!side) continue
      const name = headingText(rawName)
      if (side === 'FROM') {
        if (from) unpaired('TO', from.line)
        from = { name, line: i }
      } else if (from) {
        const range = { start: from.line, end: i + 1 }
        renames.push({
          name, rule: '', scenarios: [], text: lines.slice(range.start, range.end).join('\n'), range,
          operation: 'renamed', renamedFrom: from.name,
        })
        from = null
      } else unpaired('FROM', i)
    }
    if (from) unpaired('TO', from.line)
  }

  // Renaming and changing a requirement takes two entries. A reviewer sees one.
  for (const rename of renames) {
    const changed = requirements.find(r => r.operation === 'modified' && r.name === rename.name)
    if (changed) changed.renamedFrom = rename.renamedFrom
    else requirements.push(rename)
  }

  return {
    purpose: sectionText(source, 'purpose'),
    requirements: requirements.sort((a, b) => a.range.start - b.range.start),
    problems: problems.sort((a, b) => a.line - b.line),
  }
}

export function parseMainSpec(text: string): MainSpec {
  const source = readSource(text)
  const { lines, structure } = source
  const requirements: MainRequirement[] = []
  let recognised = false
  let open: { line: number; name: string; recognised: boolean } | null = null
  const close = (end: number) => {
    if (open) requirements.push({ ...parseBlock(source, open.name, open.line, end), recognised: open.recognised })
    open = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = structure(i)
    const section = SECTION.exec(line)?.[1]
    if (section !== undefined) {
      close(i)
      recognised = headingText(section).toLowerCase() === 'requirements'
      continue
    }
    // Under `## Requirements` the CLI reads every third-level heading as a requirement.
    const name = REQUIREMENT.exec(line)?.[1] ?? (recognised ? /^###\s+(.+)$/.exec(line)?.[1] : undefined)
    if (name !== undefined) {
      close(i)
      open = { line: i, name: headingText(name), recognised }
    }
  }
  close(lines.length)

  const title = lines.findIndex((_, i) => /^#\s+/.test(structure(i)))
  return {
    title: title < 0 ? '' : headingText(lines[title].replace(/^#\s+/, '')),
    purpose: sectionText(source, 'purpose').replace(/\n+---\s*$/, ''),
    requirements,
  }
}
