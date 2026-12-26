import type {
  ActionSettings, ArchivePreview, ChangeInfo, ChangePlan, ChangeSource, CliProblem, LifecycleSettings, LinkedPresets, NewChange, OperationActions, PlanningSave, RequirementEdit, ReviewUpdate_Deserialize, SaveOutcome, SpecEntry, SpecFile,
  SpecReview, StoredReview, ValidationIssue, ValidationItem, ValidationReport, ValidationScope,
} from '../bindings'
import { parseDeltaSpec, parseMainSpec, splitLines } from '../lib/openspec/parseSpec'
import { applyReviewUpdate, readChange } from '../lib/openspec/review'
import { fail } from './ipc'

/** The files of the demo project, below src/demo/openspec/. */
const FILES = import.meta.glob<string>('./openspec/**/*.md', { query: '?raw', import: 'default', eager: true })

export const LARGE_CHANGE = 'harbor-rulebook'
const CHANGES = 'openspec/changes'
const specPath = (id: string) => `openspec/specs/${id}/spec.md`
const now = () => Math.floor(Date.now() / 1000)

const generatedRequirement = (i: number) => `### Requirement: Rule ${i + 1}

The harbor office SHALL answer requests of kind ${i + 1} within ${(i % 12) + 1} working days${i % 3 ? '' : ', and SHALL tell the skipper when it takes longer. The deadline starts when all documents are there'}.

#### Scenario: Complete request

- **WHEN** a complete request of kind ${i + 1} arrives
- **THEN** the skipper gets an answer within ${(i % 12) + 1} working days
${i % 4 ? '' : `
#### Scenario: Missing document

- **GIVEN** a request without the document for rule ${i + 1}
- **WHEN** a clerk opens it
- **THEN** the missing document is named
`}`

interface DemoFile { text: string; revision: number }

/** Specs, changes and reviews in memory. It follows the rules of src-tauri/src/commands/spec_review/. */
export class DemoSpecs {
  private readonly files = new Map<string, DemoFile>()
  private readonly reviews = new Map<string, SpecReview>()
  private nextId = 0

  constructor(
    private readonly changes: ChangeInfo[],
    private readonly progress: (change: string) => { done: number; total: number },
    requirements: number,
    fallbackFiles: ReadonlyMap<string, Record<string, string>> = new Map(),
  ) {
    for (const [path, text] of Object.entries(FILES)) this.write(path.slice(2), text)
    if (requirements > 0) {
      const rules = Array.from({ length: requirements }, (_, i) => generatedRequirement(i))
      const half = Math.ceil(rules.length / 2)
      this.write(`${CHANGES}/${LARGE_CHANGE}/proposal.md`, '## Why\n\nThe rules live in a binder.\n')
      this.write(`${CHANGES}/${LARGE_CHANGE}/specs/deadlines/spec.md`, `## ADDED Requirements\n\n${rules.slice(0, half).join('\n')}`)
      this.write(`${CHANGES}/${LARGE_CHANGE}/specs/exceptions/spec.md`, `## ADDED Requirements\n\n${rules.slice(half).join('\n')}`)
    }
    for (const change of changes) {
      const folder = this.folder(change.name)
      for (const [file, text] of Object.entries(fallbackFiles.get(change.name) ?? {})) {
        if (file.endsWith('.md') && !this.files.has(`${folder}/${file}`)) this.write(`${folder}/${file}`, text)
      }
      for (const id of change.specs) {
        const path = `${folder}/specs/${id}/spec.md`
        if (!this.files.has(path)) this.write(path, `## ADDED Requirements\n\n${generatedRequirement(0)}`)
      }
    }
    if (changes.some(change => change.name === 'add-berth-reservations')) this.reviews.set('add-berth-reservations', this.startedReview())
  }

  /** Overwrites a file the way an editor or an agent would. */
  write(path: string, text: string) {
    this.files.set(path, { text, revision: (this.files.get(path)?.revision ?? 0) + 1 })
  }

  /** Writes a document and lists the change with it. */
  saveDocument(path: string, text: string) {
    this.write(path, text)
    const [, , name, ...rest] = path.split('/')
    const change = this.changes.find(c => c.name === name) ?? fail(`There is no openspec/changes/${name} any more`)
    const file = rest.join('/')
    const id = /^specs\/(.+)\/spec\.md$/.exec(file)?.[1]
    if (id && !change.specs.includes(id)) change.specs = [...change.specs, id].sort()
    Object.assign(change, file === 'proposal.md' ? { has_proposal: true } : file === 'design.md' ? { has_design: true } : file === 'tasks.md' ? { has_tasks: true, task_files: ['tasks.md'] } : {})
  }

  read(path: string): SpecFile | null {
    const file = this.files.get(path)
    return file ? { path, text: file.text, hash: `r${file.revision}` } : null
  }

  document(change: string, name: string): string | null {
    return this.read(`${this.folder(change)}/${name}`)?.text ?? null
  }

  source(name: string): ChangeSource {
    const change = this.changes.find(c => c.name === name) ?? fail(`The change “${name}” does not exist any more`)
    const folder = `${this.folder(name)}/`
    const files = [...this.files.keys()].filter(path => path.startsWith(folder)).sort().map(path => this.read(path)!)
    const capability = (path: string) => /^specs\/(.+)\/spec\.md$/.exec(path.slice(folder.length))?.[1]
    return {
      change: name,
      is_archived: change.is_archived,
      capabilities: files.flatMap(delta => {
        const id = capability(delta.path)
        return id ? [{ id, delta, main: this.read(specPath(id)) }] : []
      }),
      documents: files.filter(file => !capability(file.path)),
    }
  }

  specs(): SpecEntry[] {
    const entries = new Map<string, SpecEntry>()
    const entry = (id: string) => {
      const found = entries.get(id) ?? { id, file: this.read(specPath(id)), changes: [] }
      entries.set(id, found)
      return found
    }
    for (const path of this.files.keys()) {
      const id = /^openspec\/specs\/(.+)\/spec\.md$/.exec(path)?.[1]
      if (id) entry(id)
    }
    for (const change of this.changes) {
      if (!change.is_archived) for (const id of change.specs) entry(id).changes.push(change.name)
    }
    return [...entries.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
  }

  save({ path, expected_hash, start, end, text }: RequirementEdit): SaveOutcome {
    const file = this.read(path) ?? fail(`Cannot read ${path}`)
    if (file.hash !== expected_hash) return { outcome: 'conflict', file }
    const lines = splitLines(file.text)
    this.write(path, [...lines.slice(0, start), ...text.trimEnd().split('\n'), '', ...lines.slice(end)].join('\n'))
    return { outcome: 'saved', file: this.read(path)! }
  }

  review(change: string): StoredReview {
    return {
      review: this.reviews.get(change) ?? {
        accepted: {},
        comments: [],
        review_state: 'open',
        next_batch_id: 1,
        batches: [],
        artifact_snapshots: {},
      },
      damaged_copy: null,
    }
  }

  updateReview(change: string, update: ReviewUpdate_Deserialize): StoredReview {
    this.reviews.set(change, applyReviewUpdate(this.review(change).review, update, `n${++this.nextId}`))
    return this.review(change)
  }

  plan(name: string): ChangePlan {
    const has = (file: string) => this.document(name, file) !== null
    const hasSpecs = this.source(name).capabilities.length > 0
    const artifact = (id: string, output: string, written: boolean, requires: string[], ready: boolean) =>
      ({ id, output, requires, status: written ? 'done' : ready ? 'ready' : 'blocked', files: !written ? [] : id === 'specs' ? this.source(name).capabilities.map(c => `specs/${c.id}/spec.md`) : [output] })
    const { done, total } = this.progress(name)
    const [proposal, design] = [has('proposal.md'), has('design.md')]
    const artifacts = [
      artifact('proposal', 'proposal.md', proposal, [], true),
      artifact('design', 'design.md', design, ['proposal'], proposal),
      artifact('specs', 'specs/**/*.md', hasSpecs, ['proposal'], proposal),
      artifact('tasks', 'tasks.md', has('tasks.md'), ['specs', 'design'], hasSpecs && design),
    ]
    return { schema: 'spec-driven', artifacts, planned: has('tasks.md'), tasks_done: done, tasks_total: total }
  }

  /** Finds the mistakes that OpenSpec reports most, in the words of its CLI. */
  validate(scope: ValidationScope): ValidationReport {
    if (scope.kind === 'archived') {
      const archived = this.changes.filter(change => change.is_archived)
      const items = archived.flatMap((change): ValidationItem[] => {
        const { done, total } = this.progress(change.name)
        return done === total ? [] : [{
          id: change.name, kind: 'change', valid: false,
          issues: [{ level: 'ERROR', path: 'tasks.md', line: null, message: `${total - done} incomplete ${total - done === 1 ? 'task' : 'tasks'} (${done}/${total} completed)` }],
        }]
      })
      return { total: archived.length, passed: archived.length - items.length, items }
    }
    const active = this.changes.filter(change => !change.is_archived && (scope.kind === 'all' || change.name === scope.name))
    const items = active.map(change => this.validateChange(change.name))
    if (scope.kind === 'all' && scope.strict) for (const item of items) item.valid &&= !item.issues.some(issue => issue.level === 'WARNING')
    const specs = scope.kind === 'all' ? this.specs().filter(spec => spec.file).length : 0
    return {
      total: items.length + specs,
      passed: items.filter(item => item.valid).length + specs,
      items: items.filter(item => item.issues.length > 0),
    }
  }

  /** One collection from the repository of the team, and one folder next to the project. */
  presets: LinkedPresets = {
    links: [
      { source: 'git@git.example:harbor/presets.git', commit: '4f1c2a90be7d3358c0a1', presets: ['harbor-quality', 'harbor-security'] },
      { source: '../office-presets', commit: null, presets: ['office'] },
    ],
    problem: null,
  }

  lifecycle: LifecycleSettings = {
    own: { actions: [
      { id: 'run-the-tests', title: 'Run the tests', description: 'Runs all tests and stops when one fails.', instructions: 'Run `bun run test`. Stop and report the failures when a test fails.' },
      { id: 'tell-the-office', title: 'Tell the harbor office', description: '', instructions: 'Write two sentences for the clerks about what is new, and show them to me.' },
    ],
    triggers: [
      { hook: 'change.archive.before', action: 'run-the-tests', mode: 'auto' },
      { hook: 'change.archive.completed', action: 'tell-the-office', mode: 'suggest' },
    ] },
    hash: '1',
    presets: [{ preset: 'harbor-quality', hooks: [{ hook: 'change.apply.completed', actions: [{ id: 'review-the-code', mode: 'suggest', title: 'Review the code', description: null, instructions: 'Review the changes against the design.' }] }], problem: null }],
    problem: null,
  }

  /** The sample project of the Learn page stays as small as its files. */
  forgetAgentSettings() {
    this.presets = { links: [], problem: null }
    this.lifecycle = { ...this.lifecycle, own: { actions: [], triggers: [] }, presets: [] }
  }

  saveLifecycle(own: ActionSettings, hash: string | null): PlanningSave {
    const file = { path: 'openspec/config.yaml', text: '', hash: this.lifecycle.hash! }
    if (hash !== file.hash) return { outcome: 'conflict', file }
    this.lifecycle = { ...this.lifecycle, own, hash: String(++this.nextId) }
    return { outcome: 'saved', file: { ...file, hash: this.lifecycle.hash! } }
  }

  operationActions(operation: 'create' | 'apply' | 'archive'): OperationActions {
    const { own: { actions, triggers }, presets } = this.lifecycle
    const at = (hook: string) => [
      ...presets.flatMap(preset => preset.hooks.filter(entry => entry.hook === hook).flatMap(entry => entry.actions)),
      ...triggers.filter(trigger => trigger.hook === hook).map(({ action, mode }) => {
        const { title, description, instructions } = actions.find(({ id }) => id === action)!
        return { id: action, mode, title: title || action, description: description || null, instructions }
      }),
    ]
    return { before: at(`change.${operation}.before`), completed: at(`change.${operation}.completed`), problem: null }
  }

  private validateChange(name: string): ValidationItem {
    const issues: ValidationIssue[] = []
    const { requirements } = readChange(this.source(name))
    const add = (level: string, path: string, message: string) => issues.push({ level, path, line: null, message })
    if (requirements.length === 0) add('ERROR', 'file', 'Change must have at least one delta. No deltas found.')
    for (const { capability, requirement, original } of requirements) {
      const { operation, name: title, rule, scenarios, renamedFrom } = requirement
      const [kind, path] = [operation.toUpperCase(), `${capability}/spec.md`]
      if (operation === 'added' || operation === 'modified') {
        if (scenarios.length === 0) add('ERROR', path, `${kind} "${title}" must include at least one scenario`)
        if (!/\b(SHALL|MUST)\b/.test(rule)) add('ERROR', path, `${kind} "${title}" must contain SHALL or MUST`)
      }
      if (operation !== 'added' && !original) {
        add('INFO', path, `Archive would refuse this delta: ${capability} ${kind} failed for header "### Requirement: ${renamedFrom ?? title}" - not found`)
      }
    }
    return { id: name, kind: 'change', valid: !issues.some(issue => issue.level === 'ERROR'), issues }
  }

  create({ name, description, goal }: Pick<NewChange, 'name' | 'description' | 'goal'>) {
    if (this.changes.some(change => change.name === name)) fail(`Change '${name}' already exists`)
    this.changes.unshift({
      name, slug: name, is_archived: false, has_proposal: false, has_design: false, has_tasks: false, task_files: [],
      last_modified: String(now()), specs: [],
    })
    this.write(`${CHANGES}/${name}/README.md`, `# ${name}\n\n${[description, goal].filter(Boolean).join('\n\n')}\n`)
  }

  previewArchive(name: string): ArchivePreview {
    const { done, total } = this.progress(name)
    const change = readChange(this.source(name))
    const invalid = this.validateChange(name)
    const blocked = change.requirements.find(requirement => requirement.warning)
    const merges = change.capabilities.map(({ id }) => {
      const before = this.read(specPath(id))?.text ?? null
      return { id, before, after: this.merged(name, id, before) }
    })
    const refusal: CliProblem | null = !invalid.valid
      ? { code: 'archive_validation_failed', message: `Validation failed for change '${name}'.`, fix: 'Fix the errors, or rerun with --no-validate.' }
      : blocked?.warning ? { code: 'archive_spec_update_failed', message: blocked.warning, fix: 'Fix the change delta specs and rerun. No files were changed.' } : null
    return {
      archived_as: refusal ? null : `${new Date().toISOString().slice(0, 10)}-${name}`,
      refusal,
      unfinished_tasks: done < total,
      merges: refusal ? [] : merges,
      warnings: [],
      agent_actions: this.operationActions('archive'),
      fingerprint: this.fingerprint(name),
    }
  }

  archive(name: string, fingerprint: string, allowUnfinished: boolean): string {
    const preview = this.previewArchive(name)
    if (fingerprint !== preview.fingerprint) fail('The files changed since the preview. Nothing was archived.')
    if (preview.unfinished_tasks && !allowUnfinished) fail('This change has unfinished tasks. Nothing was archived.')
    const archived = preview.archived_as ?? fail(preview.refusal?.message ?? 'OpenSpec refused to archive this change')
    for (const { id, after } of preview.merges) {
      if (after === null) this.files.delete(specPath(id))
      else this.write(specPath(id), after)
    }
    for (const { path, text } of [...this.source(name).capabilities.map(c => c.delta), ...this.source(name).documents]) {
      this.files.delete(path)
      this.write(path.replace(`${CHANGES}/${name}/`, `${CHANGES}/archive/${archived}/`), text)
    }
    const review = this.reviews.get(name)
    if (review) this.reviews.set(archived, review)
    this.reviews.delete(name)
    const change = this.changes.find(c => c.name === name)
    if (change) Object.assign(change, { name: archived, is_archived: true })
    return archived
  }

  deleteArchived(name: string): boolean {
    const at = this.changes.findIndex(change => change.is_archived && change.name === name)
    if (at >= 0) this.changes.splice(at, 1)
    return at >= 0
  }

  private fingerprint(name: string): string {
    const { capabilities, documents } = this.source(name)
    return [...documents, ...capabilities.flatMap(c => [c.delta, c.main])].map(file => file?.hash).join()
  }

  private merged(name: string, id: string, before: string | null): string {
    const delta = parseDeltaSpec(this.document(name, `specs/${id}/spec.md`) ?? '')
    const main = before === null
      ? { purpose: delta.purpose || `TBD - created by archiving change ${name}. Update Purpose after archive.`, requirements: [] }
      : parseMainSpec(before)
    const blocks = main.requirements.map(({ name: title, text }) => ({ title, text }))
    for (const { operation, name: title, renamedFrom, text } of delta.requirements) {
      const at = blocks.findIndex(block => block.title === (renamedFrom ?? title))
      if (operation === 'added') blocks.push({ title, text })
      else if (operation === 'removed') blocks.splice(at, 1)
      else if (operation === 'modified') blocks[at] = { title, text }
      else blocks[at] = { title, text: blocks[at].text.replace(renamedFrom!, title) }
    }
    return `# ${id}\n\n## Purpose\n\n${main.purpose}\n\n## Requirements\n\n${blocks.map(block => block.text.trimEnd()).join('\n\n')}\n`
  }

  private folder(change: string) {
    const archived = this.changes.find(c => c.name === change)?.is_archived
    return archived ? `${CHANGES}/archive/${change}` : `${CHANGES}/${change}`
  }

  /** A review in progress: some accepted, one of them edited afterwards, and two comments. */
  private startedReview(): SpecReview {
    const { requirements } = readChange(this.source('add-berth-reservations'))
    const accept = (name: string, edit = (text: string) => text) => {
      const { key, hash, requirement } = requirements.find(r => r.requirement.name === name)!
      const text = edit(requirement.text)
      return [key, { hash: text === requirement.text ? hash : 'older', text, at: now() - 5400 }] as const
    }
    const comment = (id: string, name: string, scenario: string | null, body: string) =>
      ({ id, requirement: requirements.find(r => r.requirement.name === name)!.key, scenario, body, created_at: now() - 3600, resolved: false })
    return {
      accepted: Object.fromEntries([
        accept('Reserve a berth'),
        accept('Cancel a reservation', text => text.replace('until the vessel has arrived', 'up to one hour before arrival').replace(' and stays visible in the history', '')),
      ]),
      comments: [
        { ...comment('c1', 'Reject overlapping reservations', 'Overlap', 'Show the phone number of the other skipper too. Clerks call them anyway.'), anchor: null, batch_id: null },
        { ...comment('c2', 'Search reservations', null, 'Is 300 ms measured in the browser or on the server?'), anchor: null, batch_id: null },
      ],
      review_state: 'open',
      next_batch_id: 1,
      batches: [],
      artifact_snapshots: {},
    }
  }
}
