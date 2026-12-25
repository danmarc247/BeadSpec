/**
 * Pack and formula metadata for the generic "Choose how work is done" workflow picker.
 * Driven by the Gas City pack evaluation: no pack has a screen of its own.
 */

export type WorkflowScope = 'issue' | 'change' | 'scratch'
export type InteractionMode = 'interactive' | 'autonomous' | 'headless'
export type ReviewMode = 'report' | 'agent' | 'interactive'
export type DrainPolicy = 'separate' | 'same-session'
export type BrainstormingApprovalMode = 'autonomous' | 'interactive'

export interface WorkflowFormulaOption {
  name: string
  label: string
  description: string
  warning?: string
}

export interface WorkflowPack {
  id: string
  name: string
  shortLabel: string
  description: string
  tags: readonly string[]
  /** Formula selected automatically for each scope. */
  formulas: Partial<Record<WorkflowScope, string>>
  /** Explicit list of selectable formulas (used for pr-pipeline). */
  extraFormulas?: readonly WorkflowFormulaOption[]
  /** Whether this pack's document checks require project-local check files. */
  requiresCheckFiles: boolean
  /** Compiled step count for a full build, when known. */
  compiledSteps?: number
  /** Pack-specific default for review_mode. */
  defaultReviewMode: ReviewMode
  /** Extra note shown before launch. */
  note?: string
  /** Superpowers-only brainstorming gate setting. */
  hasBrainstormingMode?: boolean
}

/**
 * Unsafe pr-pipeline formulas hidden from the picker:
 * - mol-pr-triage only works on gastownhall/gascity.
 * - mol-pr-from-issue targets a fork's parent repository and can open a PR upstream.
 */
export const HIDDEN_WORKFLOW_FORMULAS: ReadonlySet<string> = new Set([
  'mol-pr-triage',
  'mol-pr-from-issue',
])

export function isHiddenWorkflowFormula(name: string): boolean {
  return HIDDEN_WORKFLOW_FORMULAS.has(name)
}

export const REQUIRED_CHECK_PATHS = [
  {
    id: 'gc-check-scripts',
    path: '.gc/scripts/checks/',
    label: 'Document check scripts',
    reason: 'Method pack document checks run scripts inside .gc/scripts/checks/ and stop without retry if they are missing.',
  },
  {
    id: 'build-schemas',
    path: 'schemas/build',
    label: 'Build artifact schemas',
    reason: 'Document checks validate written artifacts against schemas/build in the project folder.',
  },
] as const

export const WORKFLOW_PACKS: readonly WorkflowPack[] = [
  {
    id: 'superpowers',
    name: 'Superpowers',
    shortLabel: 'Build test-first',
    description: 'Agrees on the design, writes a failing test first, implements the change, and runs a task review.',
    tags: ['Test-first', 'Waiting gate'],
    formulas: {
      issue: 'superpowers-development',
      change: 'superpowers-implementation',
      scratch: 'superpowers-build',
    },
    requiresCheckFiles: true,
    compiledSteps: 63,
    defaultReviewMode: 'agent',
    hasBrainstormingMode: true,
    note: 'Sets a waiting-human gate when interactive brainstorming approval is enabled.',
  },
  {
    id: 'compound-engineering',
    name: 'Compound Engineering',
    shortLabel: 'Build with many reviewers',
    description: 'Uses specialist review lanes for the plan and code, then records lessons at the end.',
    tags: ['Many reviewers'],
    formulas: {
      issue: 'compound-work',
      change: 'compound-implementation',
      scratch: 'compound-build',
    },
    requiresCheckFiles: true,
    compiledSteps: 108,
    defaultReviewMode: 'agent',
    note: 'Starts up to 108 compiled steps across specialist reviewers, which uses more agent turns than other packs.',
  },
  {
    id: 'gstack',
    name: 'gstack',
    shortLabel: 'Build with QA and release checks',
    description: 'Runs design, engineering, QA, security, and release-readiness reviews around implementation.',
    tags: ['Asks questions', 'QA & release'],
    formulas: {
      issue: 'gstack-work',
      change: 'gstack-implementation',
      scratch: 'gstack-build',
    },
    requiresCheckFiles: true,
    compiledSteps: 84,
    defaultReviewMode: 'interactive',
    note: 'Interactive review pauses inside the agent session; BeadSpec+ shows the session as active rather than waiting for input.',
  },
  {
    id: 'bmad',
    name: 'BMAD',
    shortLabel: 'Build from stories (BMAD)',
    description: 'Document-first method with requirements, architecture, story decomposition, and readiness checks.',
    tags: ['Own planning'],
    formulas: {
      issue: 'bmad-story-development',
      change: 'bmad-implementation',
      scratch: 'bmad-build',
    },
    requiresCheckFiles: true,
    compiledSteps: 41,
    defaultReviewMode: 'agent',
    note: 'Brings its own planning stages. In OpenSpec projects, per-issue story development avoids duplicating OpenSpec plans.',
  },
  {
    id: 'pr-pipeline',
    name: 'PR Pipeline',
    shortLabel: 'Pull request checks',
    description: 'Checklists for planning work, mapping blast radius, reviewing a pull request, and pre-push checks.',
    tags: ['Pull requests'],
    formulas: {
      issue: 'mol-pr-start',
      change: 'mol-pr-blast-radius',
      scratch: 'mol-pr-review',
    },
    extraFormulas: [
      { name: 'mol-pr-start', label: 'Plan issue PR', description: 'Creates a pull request plan for an issue.' },
      { name: 'mol-pr-blast-radius', label: 'Map blast radius', description: 'Lists files and flows a change could affect.' },
      { name: 'mol-pr-review', label: 'Review pull request', description: 'Runs structured review checks on an existing PR.' },
      {
        name: 'mol-pr-ship',
        label: 'Pre-push checks',
        description: 'Runs verification checks before pushing a branch.',
        warning: 'mol-pr-ship may edit files unless skip_simplify is enabled.',
      },
      // Unsafe formulas kept in source metadata only to verify filtering:
      { name: 'mol-pr-triage', label: 'PR triage', description: 'Gas City repository only.' },
      { name: 'mol-pr-from-issue', label: 'PR from issue', description: 'Targets fork parent repository.' },
    ],
    requiresCheckFiles: false,
    defaultReviewMode: 'report',
    note: 'Requires a signed-in GitHub CLI (gh). Unsafe repository-targeting formulas are hidden.',
  },
  {
    id: 'gascity',
    name: 'Gas City Base',
    shortLabel: 'Plain Gas City build',
    description: 'Standard Gas City build formulas using built-in worker roles without extra methodology checks.',
    tags: ['Built-in'],
    formulas: {
      issue: 'do-work',
      change: 'build-from-convoy',
      scratch: 'build-basic',
    },
    requiresCheckFiles: false,
    compiledSteps: 38,
    defaultReviewMode: 'agent',
    note: 'Uses built-in check paths and requires an origin Git remote for worktree setup.',
  },
]

export function visibleExtraFormulas(pack: WorkflowPack): WorkflowFormulaOption[] {
  return (pack.extraFormulas ?? []).filter(option => !isHiddenWorkflowFormula(option.name))
}

export function resolveWorkflowFormula(pack: WorkflowPack, scope: WorkflowScope, chosenFormula?: string): string {
  if (chosenFormula && !isHiddenWorkflowFormula(chosenFormula)) return chosenFormula
  return pack.formulas[scope] ?? pack.formulas.issue ?? pack.formulas.scratch ?? ''
}

export interface WorkflowSettings {
  artifactRoot: string
  interactionMode: InteractionMode
  reviewMode: ReviewMode
  drainPolicy: DrainPolicy
  brainstormingApprovalMode: BrainstormingApprovalMode
  push: boolean
  openPr: boolean
}

export const INTERACTION_MODES: readonly InteractionMode[] = ['interactive', 'autonomous', 'headless']
export const REVIEW_MODES: readonly ReviewMode[] = ['report', 'agent', 'interactive']
export const DRAIN_POLICIES: readonly DrainPolicy[] = ['separate', 'same-session']
export const BRAINSTORMING_MODES: readonly BrainstormingApprovalMode[] = ['autonomous', 'interactive']

export function defaultWorkflowSettings(pack: WorkflowPack): WorkflowSettings {
  return {
    artifactRoot: 'plans/workflow/build',
    interactionMode: 'interactive',
    reviewMode: pack.defaultReviewMode,
    drainPolicy: 'separate',
    brainstormingApprovalMode: 'autonomous',
    push: false,
    openPr: false,
  }
}

export function validateWorkflowSettings(
  pack: WorkflowPack,
  scope: WorkflowScope,
  settings: WorkflowSettings,
): string[] {
  const errors: string[] = []
  if (scope === 'scratch' && pack.id !== 'pr-pipeline' && !settings.artifactRoot.trim()) {
    errors.push('Artifact folder is required for a build from scratch.')
  }
  if (settings.artifactRoot.includes('..') || settings.artifactRoot.startsWith('/')) {
    errors.push('Artifact folder must be a relative path inside the project.')
  }
  if (!INTERACTION_MODES.includes(settings.interactionMode)) {
    errors.push(`Unsupported interaction mode: ${settings.interactionMode}.`)
  }
  if (!REVIEW_MODES.includes(settings.reviewMode)) {
    errors.push(`Unsupported review mode: ${settings.reviewMode}.`)
  }
  if (!DRAIN_POLICIES.includes(settings.drainPolicy)) {
    errors.push(`Unsupported drain policy: ${settings.drainPolicy}.`)
  }
  if (pack.hasBrainstormingMode && !BRAINSTORMING_MODES.includes(settings.brainstormingApprovalMode)) {
    errors.push(`Unsupported brainstorming approval mode: ${settings.brainstormingApprovalMode}.`)
  }
  return errors
}

export interface SetupCheckItem {
  id: string
  path: string
  label: string
  reason: string
  present: boolean
}

export interface ProjectSetupCheckResult {
  ready: boolean
  items: SetupCheckItem[]
  missing: SetupCheckItem[]
}

export function evaluateProjectSetup(
  pack: WorkflowPack,
  presentPaths: ReadonlySet<string>,
): ProjectSetupCheckResult {
  if (!pack.requiresCheckFiles) {
    return { ready: true, items: [], missing: [] }
  }
  const items: SetupCheckItem[] = REQUIRED_CHECK_PATHS.map(req => ({
    ...req,
    present: presentPaths.has(req.path),
  }))
  const missing = items.filter(item => !item.present)
  return { ready: missing.length === 0, items, missing }
}
