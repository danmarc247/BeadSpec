/** Combines a change's specs with the reviewer's decisions. */
import type { Acceptance, ChangeSource, ReviewComment, ReviewUpdate_Deserialize, SpecReview } from '../../bindings'
import { diffLines, plainLines, type DiffLine, type DiffSide } from './diff'
import { ruleLines, scenarioLines } from './inline'
import {
  parseDeltaSpec, parseMainSpec, type DeltaRequirement, type MainRequirement, type Requirement, type SpecProblem,
} from './parseSpec'

export interface ReviewRequirement {
  /** Identifies the requirement in stored reviews. */
  key: string
  capability: string
  /** The delta file, from the project folder. */
  path: string
  requirement: DeltaRequirement
  /** The requirement in the main spec that this one changes. */
  original: MainRequirement | null
  /** Why the comparison or archiving will not work. */
  warning: string | null
  hash: string
}

export interface ReviewCapability {
  id: string
  isNew: boolean
  path: string
  requirements: ReviewRequirement[]
  problems: SpecProblem[]
}

export interface ReviewChange {
  change: string
  capabilities: ReviewCapability[]
  requirements: ReviewRequirement[]
}

/** `changed` was accepted, but its text is different now. */
export type ReviewState = 'open' | 'accepted' | 'changed'

export interface ReviewItem extends ReviewRequirement {
  state: ReviewState
  acceptance: Acceptance | null
  comments: ReviewComment[]
  openComments: number
}

export interface ReviewProgress { accepted: number; changed: number; total: number; openComments: number }

/** cyrb53, a 53-bit hash. It notices edits; it is no protection against forgery. */
function hashText(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/** Changes with the meaning of a requirement, not with blank lines or trailing spaces. */
export function requirementHash({ operation, renamedFrom, text }: DeltaRequirement): string {
  const lines = text.split('\n').map(line => line.trimEnd()).filter(Boolean)
  return hashText([operation, renamedFrom ?? '', ...lines].join('\n'))
}

export const requirementKey = (capability: string, name: string) => `${capability}\n${name}`

const sameName = (a: string, b: string) => a.toLowerCase().replace(/\s+/g, ' ') === b.toLowerCase().replace(/\s+/g, ' ')

function warningFor({ operation }: DeltaRequirement, wanted: string, main: MainRequirement[] | null, original?: MainRequirement) {
  if (operation === 'added') {
    return original ? 'The main spec already has a requirement with this name. OpenSpec will refuse to archive the change.' : null
  }
  if (!main) return 'There is no main spec for this capability, so there is nothing to compare with. OpenSpec will refuse to archive the change.'
  if (!original) {
    const close = main.find(other => sameName(other.name, wanted))
    return close
      ? `The main spec calls this requirement “${close.name}”. The names must match exactly, or OpenSpec will refuse to archive the change.`
      : `The main spec has no requirement “${wanted}”, so there is nothing to compare with. OpenSpec will refuse to archive the change.`
  }
  return original.recognised
    ? null
    : 'In the main spec this requirement is not under “## Requirements”. OpenSpec does not see it there and will refuse to archive the change.'
}

export function readChange(source: ChangeSource): ReviewChange {
  const capabilities = source.capabilities.map(({ id, delta, main }): ReviewCapability => {
    const spec = parseDeltaSpec(delta.text)
    // The main specs of an archived change already contain it, or something newer.
    const existing = main && !source.is_archived ? parseMainSpec(main.text).requirements : null
    const byName = new Map(existing?.map(requirement => [requirement.name, requirement]))
    const uses = new Map<string, number>()
    const requirements = spec.requirements.map((requirement): ReviewRequirement => {
      const use = (uses.get(requirement.name) ?? 0) + 1
      uses.set(requirement.name, use)
      const wanted = requirement.renamedFrom ?? requirement.name
      const original = byName.get(wanted)
      return {
        key: requirementKey(id, requirement.name) + (use > 1 ? `\n${use}` : ''),
        capability: id,
        path: delta.path,
        requirement,
        original: requirement.operation === 'added' ? null : original ?? null,
        warning: source.is_archived ? null : warningFor(requirement, wanted, existing, original),
        hash: requirementHash(requirement),
      }
    })
    return {
      id, path: delta.path, problems: spec.problems, requirements,
      isNew: source.is_archived ? requirements.every(r => r.requirement.operation === 'added') : !main,
    }
  })
  return {
    change: source.change,
    capabilities,
    requirements: capabilities.flatMap(capability => capability.requirements),
  }
}

export function reviewItems({ requirements }: ReviewChange, review: SpecReview): ReviewItem[] {
  const comments = new Map<string, ReviewComment[]>()
  for (const comment of review.comments ?? []) {
    const list = comments.get(comment.requirement)
    if (list) list.push(comment)
    else comments.set(comment.requirement, [comment])
  }
  return requirements.map(requirement => {
    const acceptance = review.accepted?.[requirement.key] ?? null
    const own = comments.get(requirement.key) ?? []
    return {
      ...requirement,
      acceptance,
      state: !acceptance ? 'open' : acceptance.hash === requirement.hash ? 'accepted' : 'changed',
      comments: own,
      openComments: own.filter(comment => !comment.resolved).length,
    }
  })
}

/** Comments whose requirement was removed from the change or renamed outside the app. */
export function orphanedComments({ requirements }: ReviewChange, review: SpecReview): ReviewComment[] {
  const keys = new Set(requirements.map(requirement => requirement.key))
  return (review.comments ?? []).filter(comment => !keys.has(comment.requirement))
}

export const reviewProgress = (items: ReviewItem[]): ReviewProgress => ({
  accepted: items.filter(item => item.state === 'accepted').length,
  changed: items.filter(item => item.state === 'changed').length,
  total: items.length,
  openComments: items.reduce((sum, item) => sum + item.openComments, 0),
})

/** The result of an update, as `update_spec_review` stores it. Used to show it at once. */
export function applyReviewUpdate(review: SpecReview, update: ReviewUpdate_Deserialize, newId = 'saving'): SpecReview {
  const accepted = { ...review.accepted }
  const comments = review.comments ?? []
  const base = {
    review_state: review.review_state ?? 'open',
    next_batch_id: review.next_batch_id ?? 1,
    batches: review.batches ?? [],
    artifact_snapshots: review.artifact_snapshots ?? {},
  }
  const edit = (id: string, patch: Partial<ReviewComment>) => comments.map(c => (c.id === id ? { ...c, ...patch } : c))
  switch (update.action) {
    case 'set_acceptance':
      if (update.acceptance) accepted[update.requirement] = update.acceptance
      else delete accepted[update.requirement]
      return { ...base, accepted, comments }
    case 'add_comment': {
      const { requirement, scenario = null, body } = update
      const comment: ReviewComment = { id: newId, requirement, scenario, body, created_at: Math.floor(Date.now() / 1000), resolved: false, anchor: null, batch_id: null }
      return { ...base, accepted, comments: [...comments, comment] }
    }
    case 'add_selection_comment': {
      const comment: ReviewComment = {
        id: newId,
        requirement: update.requirement,
        scenario: null,
        body: update.body,
        created_at: Math.floor(Date.now() / 1000),
        resolved: false,
        anchor: {
          path: update.anchor.path,
          quote: update.anchor.quote,
          prefix: update.anchor.prefix ?? '',
          suffix: update.anchor.suffix ?? '',
          line_start: update.anchor.line_start,
          line_end: update.anchor.line_end,
        },
        batch_id: null,
      }
      return { ...base, accepted, comments: [...comments, comment] }
    }
    case 'reanchor_comment':
      return {
        ...base,
        accepted,
        comments: edit(update.id, {
          anchor: {
            path: update.anchor.path,
            quote: update.anchor.quote,
            prefix: update.anchor.prefix ?? '',
            suffix: update.anchor.suffix ?? '',
            line_start: update.anchor.line_start,
            line_end: update.anchor.line_end,
          },
        }),
      }
    case 'edit_comment': return { ...base, accepted, comments: edit(update.id, { body: update.body }) }
    case 'resolve_comment': return { ...base, accepted, comments: edit(update.id, { resolved: update.resolved }) }
    case 'delete_comment': return { ...base, accepted, comments: comments.filter(c => c.id !== update.id) }
    case 'submit_review_batch': {
      const batchId = Math.max(1, base.next_batch_id)
      const ids: string[] = []
      const nextComments = comments.map(c => {
        if (c.batch_id == null && !c.resolved) {
          ids.push(c.id)
          return { ...c, batch_id: batchId }
        }
        return c
      })
      const snapshots: Record<string, string> = {}
      for (const [k, v] of Object.entries(update.snapshots)) {
        if (v !== undefined) snapshots[k] = v
      }
      return {
        ...base,
        accepted,
        comments: nextComments,
        next_batch_id: batchId + 1,
        review_state: update.end_after ? 'ended' : base.review_state,
        artifact_snapshots: Object.keys(snapshots).length > 0 ? snapshots : base.artifact_snapshots,
        batches: [
          ...base.batches,
          {
            id: batchId,
            submitted_at: Math.floor(Date.now() / 1000),
            summary: update.summary ?? null,
            comment_ids: ids,
            end_after: update.end_after,
            agent_status: 'pending',
            agent_reply: null,
            replied_at: null,
          },
        ],
      }
    }
    case 'set_review_state':
      return { ...base, accepted, comments, review_state: update.state }
    case 'record_agent_reply':
      return {
        ...base,
        accepted,
        comments,
        batches: base.batches.map(b =>
          b.id === update.batch_id
            ? {
                ...b,
                agent_status: update.status,
                agent_reply: update.reply ?? b.agent_reply,
                replied_at: update.reply ? Math.floor(Date.now() / 1000) : b.replied_at,
              }
            : b,
        ),
      }
    case 'rename_requirement':
      if (accepted[update.from]) {
        accepted[update.to] = accepted[update.from]
        delete accepted[update.from]
      }
      return { ...base, accepted, comments: comments.map(c => (c.requirement === update.from ? { ...c, requirement: update.to } : c)) }
  }
}

export type ReviewFilter = 'all' | 'open' | 'commented'

export const matchesFilter = (item: ReviewItem, filter: ReviewFilter) =>
  filter === 'all' || (filter === 'open' ? item.state !== 'accepted' : item.openComments > 0)

export interface ScenarioView {
  name: string
  /** Set when the example has another name in the older version. */
  oldName: string | null
  side: DiffSide | 'changed'
  lines: DiffLine[]
}

/** A requirement as shown on a card: one version, or the difference between two. */
export interface RequirementView { rule: DiffLine[]; scenarios: ScenarioView[] }

export const plainView = (requirement: Requirement): RequirementView => ({
  rule: plainLines(ruleLines(requirement)),
  scenarios: requirement.scenarios.map(scenario =>
    ({ name: scenario.name, oldName: null, side: 'same', lines: plainLines(scenarioLines(scenario)) })),
})

export function diffView(before: Requirement, after: Requirement): RequirementView {
  const remaining = [...before.scenarios]
  const scenarios = after.scenarios.map((scenario): ScenarioView => {
    const lines = scenarioLines(scenario)
    let index = remaining.findIndex(other => other.name === scenario.name)
    // A renamed example keeps its steps.
    if (index < 0) index = remaining.findIndex(other => steps(other) === steps(scenario) && steps(other) !== '')
    if (index < 0) return { name: scenario.name, oldName: null, side: 'added', lines: plainLines(lines).map(as('added')) }
    const [old] = remaining.splice(index, 1)
    const diff = diffLines(scenarioLines(old), lines)
    const renamed = old.name !== scenario.name
    return {
      name: scenario.name,
      oldName: renamed ? old.name : null,
      side: renamed || diff.some(line => line.side !== 'same') ? 'changed' : 'same',
      lines: diff,
    }
  })
  for (const old of remaining) {
    const at = before.scenarios.indexOf(old)
    const previous = before.scenarios[at - 1]
    const view: ScenarioView = { name: old.name, oldName: null, side: 'removed', lines: plainLines(scenarioLines(old)).map(as('removed')) }
    const after = previous ? scenarios.findIndex(s => (s.oldName ?? s.name) === previous.name) : -1
    scenarios.splice(previous && after < 0 ? scenarios.length : after + 1, 0, view)
  }
  return { rule: diffLines(ruleLines(before), ruleLines(after)), scenarios }
}

const steps = (scenario: Requirement['scenarios'][number]) => scenario.lines.map(line => `${line.keyword} ${line.text}`).join('\n')

const as = (side: DiffSide) => (line: DiffLine): DiffLine => ({ ...line, side, runs: line.runs.map(run => ({ ...run, side })) })

/** Reads a requirement from text on its own, such as an accepted version or an edit. */
export function readRequirement(text: string): Requirement | null {
  const { requirements } = parseMainSpec(text)
  return requirements.length === 1 ? requirements[0] : null
}

/** Why edited text cannot replace a requirement, or null. */
export function editProblem(text: string, operation: DeltaRequirement['operation']): string | null {
  const { requirements } = parseDeltaSpec(`## ${operation.toUpperCase()} Requirements\n\n${text}`)
  const first = text.trimStart().split(/\r?\n/, 1)[0]
  if (requirements.length === 0 || !/^###\s*Requirement:/i.test(first)) {
    return 'Start with a line like “### Requirement: Name”.'
  }
  if (requirements.length > 1) return 'Keep one requirement here. Add others in the file.'
  if (/^#{1,2}\s/m.test(withoutCode(text))) return 'Lines that start with “#” or “##” begin a new section and cannot be part of a requirement.'
  return null
}

const withoutCode = (text: string) => text.replace(/^\s*(`{3,}|~{3,})[\s\S]*?^\s*\1/gm, '')
