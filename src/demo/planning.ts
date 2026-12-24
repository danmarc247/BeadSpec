import type {
  ChangeDetails, PlanningSave, ProjectSettings, SettingsFile, SpecFile, WorkflowDefinition, WorkflowDocument, WorkflowSchema,
} from '../bindings'
import { fail } from './ipc'
import type { DemoSpecs } from './specs'

const document = (id: string, output: string, requires: string[], description: string): WorkflowDocument =>
  ({ id, output, requires, description, template: `${id === 'specs' ? 'spec' : id}.md` })

const STANDARD = [
  document('proposal', 'proposal.md', [], 'Why the change is needed and what it covers'),
  document('specs', 'specs/**/*.md', ['proposal'], 'The requirements that change'),
  document('design', 'design.md', ['proposal'], 'How it is built, and why this way'),
  document('tasks', 'tasks.md', ['specs', 'design'], 'The steps to build it'),
]
const QUICK = [STANDARD[1], STANDARD[3]].map(entry => ({ ...entry, requires: entry.id === 'tasks' ? ['specs'] : [] }))

const TEMPLATES: Record<string, string> = {
  'proposal.md': '## Why\n\n<!-- The problem, in one or two sentences. -->\n\n## What Changes\n\n- \n',
  'spec.md': '## Purpose\n\n<!-- What this part of the product is for. -->\n\n## ADDED Requirements\n\n### Requirement: \n\nThe system SHALL \n\n#### Scenario: \n\n- **WHEN** \n- **THEN** \n',
  'design.md': '## Context\n\n## Decisions\n\n## Risks\n',
  'tasks.md': '## 1. \n\n- [ ] 1.1 \n',
}

const schemaText = (name: string, description: string, documents: WorkflowDocument[]) => `name: ${name}
version: 1
description: ${description}
artifacts:
${documents.map(entry => `  - id: ${entry.id}\n    generates: ${JSON.stringify(entry.output)}\n    description: ${entry.description}\n    template: ${entry.template}\n    requires: [${entry.requires.join(', ')}]`).join('\n')}
apply:
  requires: [tasks]
  tracks: tasks.md
`

const CONFIG = 'openspec/config.yaml'
const OWN = 'openspec/schemas/quick-fix/'

// Settings are written so that these two functions read them again: a value is JSON, plain text or a block.
const write = (values: Record<string, unknown>) => Object.entries(values)
  .filter(([, value]) => !(value === '' || value === false || value === null || Array.isArray(value) && value.length === 0 || typeof value === 'object' && Object.keys(value).length === 0))
  .map(([key, value]) => typeof value === 'string'
    ? value.includes('\n') ? `${key}: |\n${value.trimEnd().split('\n').map(line => `  ${line}`).join('\n')}\n` : `${key}: ${/^[\w./ -]+$/.test(value) ? value : JSON.stringify(value)}\n`
    : `${key}: ${JSON.stringify(value)}\n`).join('')

function read(text: string): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const [, key, rest, block] of text.matchAll(/^(\w+):[ ]*(.*)\n?((?:[ ]{2}.*\n?|\n)*)/gm)) {
    values[key] = rest === '|' ? block.replace(/^ {2}/gm, '') : /^["[{]|^(true|false)$/.test(rest) ? JSON.parse(rest) as unknown : rest
  }
  return values
}

const settings = (text: string): ProjectSettings => {
  const { schema = '', context = '', rules = {}, operations = {} } = read(text) as { schema?: string; context?: string; rules?: Record<string, string[]>; operations?: Record<string, { guidance: string[] }> }
  return {
    schema, context, rules: Object.entries(rules).map(([name, entries]) => ({ document: name, rules: entries })),
    apply_guidance: operations.apply?.guidance ?? [], archive_guidance: operations.archive?.guidance ?? [],
  }
}

const details = (text: string): ChangeDetails => {
  const values = read(text)
  const { store = '', id = '' } = (values.initiative ?? {}) as { store?: string; id?: string }
  return {
    schema: String(values.schema ?? ''), preset: String(values.preset ?? ''), created: String(values.created ?? ''), goal: String(values.goal ?? ''),
    affected_areas: (values.affected_areas ?? []) as string[], retire_capabilities: (values.retire_capabilities ?? []) as string[],
    skip_specs: values.skip_specs === true, initiative_store: store, initiative_id: id,
  }
}

/** The settings, templates and documents of the demo project. Follows src-tauri/src/commands/spec_review/workflow/planning.rs. */
export class DemoPlanning {
  private readonly files = new Map<string, { text: string; revision: number }>()

  constructor(private readonly specs: DemoSpecs) {
    this.put(CONFIG, write({
      schema: 'spec-driven', context: 'The office works offline during storms.\nScreens are used with wet gloves.\n', rules: { proposal: ['Name the people who are affected'] },
    }))
    this.put(`${OWN}schema.yaml`, schemaText('quick-fix', 'Specs and tasks for small corrections', QUICK))
    for (const { template } of QUICK) this.put(`${OWN}templates/${template}`, TEMPLATES[template])
  }

  private put(path: string, text: string) {
    this.files.set(path, { text, revision: (this.files.get(path)?.revision ?? 0) + 1 })
  }

  private isDocument = (path: string) => path.startsWith('openspec/changes/') && !path.endsWith('/.openspec.yaml')

  read(path: string): SpecFile | null {
    if (this.isDocument(path)) return this.specs.read(path)
    if (path.endsWith('/.openspec.yaml') && !this.files.has(path)) this.put(path, write({ schema: 'spec-driven', created: '2026-12-01' }))
    const file = this.files.get(path)
    return file ? { path, text: file.text, hash: `p${file.revision}` } : null
  }

  save(path: string, text: string, hash: string | null, accepted: boolean): PlanningSave {
    const file = this.read(path)
    if ((file?.hash ?? null) !== hash) return { outcome: 'conflict', file }
    const found = this.check(path, text)
    if (found.errors.length > 0 || found.warnings.length > 0 && !accepted) return { outcome: 'problems', ...found }
    if (this.isDocument(path)) this.specs.saveDocument(path, text)
    else this.put(path, text)
    return { outcome: 'saved', file: this.read(path)! }
  }

  private check(path: string, text: string) {
    const [errors, warnings]: string[][] = [[], []]
    if (path === CONFIG || path.endsWith('/.openspec.yaml')) {
      const names = this.schemas().map(({ name }) => name)
      const { schema } = read(text)
      if (/^\w+: *\[[^\]]*$/m.test(text)) errors.push(`Could not parse ${path} (a list is not closed).`)
      else if (schema && !names.includes(String(schema))) errors.push(`There is no workflow “${String(schema)}”. Available: ${names.join(', ')}.`)
    }
    if (path === `${OWN}schema.yaml`) {
      for (const [, template] of text.matchAll(/^ *template: *(\S+)/gm)) {
        if (!this.files.has(`${OWN}templates/${template}`)) errors.push(`Template file 'templates/${template}' not found`)
      }
      if (!/^artifacts:/m.test(text)) errors.push('Invalid schema: artifacts: expected a list')
    }
    return { errors, warnings }
  }

  private settingsFile<T>(path: string, parse: (text: string) => T): SettingsFile<T> {
    const file = this.read(path)
    return { path, file, form: parse(file?.text ?? ''), problem: null, other: [] }
  }

  settings = () => this.settingsFile(CONFIG, settings)
  details = (change: string) => this.settingsFile(`openspec/changes/${change}/.openspec.yaml`, details)

  saveSettings({ schema, context, rules, apply_guidance, archive_guidance }: ProjectSettings, hash: string | null, accepted: boolean) {
    const guidance = (entries: string[]) => entries.length ? { guidance: entries } : undefined
    const operations = JSON.parse(JSON.stringify({ apply: guidance(apply_guidance), archive: guidance(archive_guidance) })) as object
    return this.save(CONFIG, write({ schema, context, rules: Object.fromEntries(rules.map(entry => [entry.document, entry.rules])), operations }), hash, accepted)
  }

  saveDetails(change: string, { initiative_store, initiative_id, ...form }: ChangeDetails, hash: string | null, accepted: boolean) {
    const initiative = initiative_store || initiative_id ? { store: initiative_store, id: initiative_id } : null
    return this.save(`openspec/changes/${change}/.openspec.yaml`, write({ ...form, initiative }), hash, accepted)
  }

  schemas(): WorkflowSchema[] {
    return this.workflows().map(({ name, description, documents }) => ({ name, description, artifacts: documents.map(({ id }) => id) }))
  }

  workflows(): WorkflowDefinition[] {
    const chosen = settings(this.files.get(CONFIG)!.text).schema || 'spec-driven'
    const standard = 'Proposal, specs, design, then tasks'
    const own = [...this.files].filter(([path]) => path.startsWith(OWN)).map(([path]) => this.read(path)!)
    return [{
      name: 'spec-driven', description: standard, source: 'package', folder: '/usr/local/lib/openspec/schemas/spec-driven', documents: STANDARD,
      files: [{ path: 'schema.yaml', text: schemaText('spec-driven', standard, STANDARD), hash: 'fixed' }, ...STANDARD.map(({ template }) => ({ path: `templates/${template}`, text: TEMPLATES[template], hash: 'fixed' }))],
    }, {
      name: 'quick-fix', description: 'Specs and tasks for small corrections', source: 'project', folder: `/home/dev/harbor/${OWN.slice(0, -1)}`, documents: QUICK, files: own,
    }].map(workflow => ({ ...workflow, is_default: workflow.name === chosen, hides: [], tasks: 'tasks.md', problem: null }))
  }

  /** What `openspec instructions` says about one document, as far as the app uses it. */
  instructions(artifact: string): string {
    const { template } = STANDARD.find(entry => entry.id === artifact) ?? fail(`Artifact '${artifact}' not found`)
    return JSON.stringify({ artifactId: artifact, template: TEMPLATES[template] })
  }
}
