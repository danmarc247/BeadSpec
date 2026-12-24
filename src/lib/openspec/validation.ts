/** Puts the messages of `openspec validate` into plain words and next to what they are about. */
import type { ValidationIssue, ValidationItem } from '../../bindings'
import type { ReviewCapability, ReviewRequirement } from './review'

export interface ExplainedIssue {
  level: 'error' | 'warning' | 'info'
  /** What is wrong and what to do. */
  text: string
  /** The CLI's own words, when `text` replaces them. */
  original: string | null
  capability: string | null
  /** Name of the requirement, if the message names one. */
  requirement: string | null
  line: number | null
}

const names = (list: string) => [...list.matchAll(/"([^"]+)"/g)].map(([, name]) => `“${name}”`).join(', ')

/** Pattern of a message, its plain version and, if it has one, the group that names the requirement. */
const RULES: [RegExp, (m: RegExpExecArray) => string, number?][] = [
  [/^(?:\w+ )?"(.+?)" must include at least one scenario/, () => 'Add at least one example (“#### Scenario: …”) that shows when the rule applies and what happens.', 1],
  [/^(?:\w+ )?"(.+?)" must contain SHALL or MUST/, () => 'Say what the system must do with the word SHALL or MUST. OpenSpec looks for one of them in the rule.', 1],
  [/^(?:\w+ )?"(.+?)" is missing requirement text/, () => 'Write the rule below the heading, before the first example.', 1],
  [/^(?:\w+ "(.+?)": )?Requirement text is very long/, () => 'This rule is long (over 500 characters). Move details into examples or split it.', 1],
  [/^MODIFIED "(.+?)" omits scenario\(s\) the current spec still has: ((?:"[^"]*"(?:, )?)+)/, m =>
    `These examples are in the main spec but not here, so archiving would drop them: ${names(m[2])}. Copy them over, or state that you remove them.`, 1],
  [/^(?:\w+ )?(?:requirement )?"(.+?)": scenario "(.+?)" is missing (.+?)\. /i, m => `The example “${m[2]}” is missing ${m[3]}. It needs a trigger and an outcome.`, 1],
  [/^Duplicate requirement in \w+: "(.+?)"/, () => 'This requirement appears twice in the file. Keep one.', 1],
  [/^Requirement present in both (\w+) and (\w+): "(.+?)"/, m => `This requirement is listed as both ${m[1].toLowerCase()} and ${m[2].toLowerCase()}. Keep one.`, 3],
  [/^Archive would refuse this delta: \S+ (?:MODIFIED|REMOVED|RENAMED) failed for header "(?:### Requirement: )?(.+?)" - not found/, () =>
    'The main spec has no requirement with this name, so the change cannot be archived.', 1],
  [/^Archive would refuse this delta: \S+ ADDED failed for header "(?:### Requirement: )?(.+?)" - already exists/, () =>
    'The main spec already has a requirement with this name, so the change cannot be archived.', 1],
  [/^Archive would refuse this delta: (\S+): target spec is structurally invalid/, m =>
    `The main spec “${m[1]}” has requirements outside its “## Requirements” section. Fix that file first, or the change cannot be archived.`],
  [/^Change must have at least one delta/, () => 'The change has no requirements yet. Add at least one file specs/<capability>/spec.md with a section such as “## ADDED Requirements”.'],
  [/^No delta sections found/, () => 'The file has no section such as “## ADDED Requirements”, so OpenSpec finds no requirements in it.'],
  [/^Delta sections .+ were found, but no requirement entries parsed/, () => 'The file has a section for requirements, but no “### Requirement: …” in it.'],
  [/^Spec must have a Purpose section/, () => 'The spec needs a “## Purpose” section that says what the capability is for, followed by “## Requirements”.'],
  [/^Purpose section is still a placeholder/, () => 'The purpose is still a placeholder. Say in the main spec what this capability is for.'],
  [/^Purpose section is too brief/, () => 'The purpose is very short (under 50 characters).'],
  [/^Requirement must have at least one scenario/, () => 'A requirement has no example. Add “#### Scenario: …” with WHEN and THEN.'],
  [/^Requirement must contain SHALL or MUST/, () => 'A requirement does not say SHALL or MUST.'],
  [/^Why section must be at least/, () => 'The “Why” section of the proposal is very short.'],
  [/^(\d+) incomplete tasks? \((\d+)\/(\d+) completed\)/, m => `${m[1]} of ${m[3]} tasks ${m[1] === '1' ? 'is' : 'are'} not ticked.`],
  [/^Consider splitting changes/, () => 'This change touches many specs. Two smaller changes are easier to review.'],
]

const ARCHIVE_REFUSAL = 'Archive would refuse this delta'
const LEVELS: Record<string, ExplainedIssue['level']> = { ERROR: 'error', WARNING: 'warning' }

export function explainIssue({ level, path, line, message }: ValidationIssue): ExplainedIssue {
  const capability = /^(?:specs\/)?(.+)\/spec\.md$/.exec(path)?.[1] ?? null
  // The CLI calls these INFO, but they are the reason why archiving fails.
  const blocksArchive = message.startsWith(ARCHIVE_REFUSAL)
  const base = { level: blocksArchive ? 'warning' as const : LEVELS[level] ?? 'info', capability, line }
  for (const [pattern, text, nameGroup] of RULES) {
    const match = pattern.exec(message)
    if (match) return { ...base, text: text(match), original: message, requirement: (nameGroup && match[nameGroup]) || null }
  }
  const named = /^(?:ADDED|MODIFIED|REMOVED|RENAMED) "(.+?)"/.exec(message)
  return { ...base, text: message, original: null, requirement: named?.[1] ?? null }
}

export const explainItem = (item: ValidationItem) => {
  const order = { error: 0, warning: 1, info: 2 }
  return item.issues.map(explainIssue).sort((a, b) => order[a.level] - order[b.level])
}

const isArchiveRefusal = ({ original }: ExplainedIssue) => !!original?.startsWith(ARCHIVE_REFUSAL)

/** The issues to show with a requirement. Its own warning already says why archiving would fail. */
export const issuesToShow = (requirement: ReviewRequirement, issues: ExplainedIssue[]) =>
  issuesFor(requirement, issues).filter(issue => !requirement.warning || !isArchiveRefusal(issue))

/** The issues of one requirement, found by its name or by the line they point at. */
export const issuesFor = ({ capability, requirement }: ReviewRequirement, issues: ExplainedIssue[]) =>
  issues.filter(issue => issue.capability === capability && (issue.requirement !== null
    ? issue.requirement === requirement.name || issue.requirement === requirement.renamedFrom
    : issue.line !== null && issue.line - 1 >= requirement.range.start && issue.line - 1 < requirement.range.end))

/** What is left once every requirement has shown its own issues. */
export function generalIssues(capabilities: ReviewCapability[], issues: ExplainedIssue[]) {
  const shown = new Set(capabilities.flatMap(capability => capability.requirements.flatMap(r => issuesFor(r, issues))))
  return issues.filter(issue => !shown.has(issue))
}
