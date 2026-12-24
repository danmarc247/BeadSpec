// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChangeDetails, ChangePlan, ChangeSource, PlanningSave, ProjectSettings, SpecFile, WorkflowDefinition } from '../../../bindings'
import { useSpecDrafts } from '../../../stores/specDrafts'
import { button, cleanupApps, click, findButton, mockCommands, press, renderApp, settle, textarea, type as typeText } from '../../../test/renderApp'
import { ChangeDetailsDialog } from './ChangeDetailsDialog'
import { ChangeDocuments } from './ChangeDocuments'
import { FileEditor } from './FileEditor'
import { ProjectConfiguration } from './ProjectConfiguration'
import { Workflows } from './Workflows'

const project = '/projects/harbor'
const folder = 'openspec/changes/add-tides/'
const file = (path: string, text: string, hash = 'h1'): SpecFile => ({ path, text, hash })
const saved = (path: string, text: string): PlanningSave => ({ outcome: 'saved', file: file(path, text, 'h2') })
const screen = () => document.body.textContent ?? ''
const field = (label: string) => {
  const match = [...document.querySelectorAll('label')].find(el => el.textContent?.startsWith(label))
  if (!match) throw new Error(`No field ${label}`)
  return (match.control ?? match.querySelector('input, select, textarea')) as HTMLInputElement & HTMLSelectElement
}
const choose = async (select: HTMLSelectElement, value: string) => {
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
}

beforeEach(() => useSpecDrafts.setState({ drafts: {} }))
afterEach(cleanupApps)

describe('editing a file', () => {
  const path = `${folder}design.md`
  const open = async (save: (args: Record<string, unknown>) => PlanningSave, onDisk: () => SpecFile | null = () => file(path, '# Design')) => {
    let isClosed = false
    const calls = mockCommands({ read_planning_file: onDisk, save_planning_file: save })
    const app = await renderApp(<FileEditor project={project} path={path} title="Edit design.md" initial="## Context" onClose={() => { isClosed = true }} />)
    await settle()
    return { app, sent: () => calls.filter(call => call.command === 'save_planning_file').map(call => call.args), isClosed: () => isClosed }
  }

  it('saves the whole text against the version that was read', async () => {
    const { sent, isClosed } = await open(({ text }) => saved(path, String(text)))
    expect(textarea().value).toBe('# Design')
    expect(button('Save')).toHaveProperty('disabled', true)
    await typeText(textarea(), '# Better design')
    await press(textarea(), 'Enter', { ctrlKey: true })
    expect(sent()).toEqual([{ projectPath: project, path, text: '# Better design', expectedHash: 'h1', acceptWarnings: false }])
    expect(isClosed()).toBe(true)
    expect(useSpecDrafts.getState().drafts).toEqual({})
  })

  it('starts a missing file with the given text and creates it', async () => {
    const { sent } = await open(({ text }) => saved(path, String(text)), () => null)
    expect(textarea().value).toBe('## Context')
    await click(button('Create file'))
    expect(sent()[0]).toMatchObject({ text: '## Context', expectedHash: null })
  })

  it('shows why OpenSpec refuses a text, and lets warnings be accepted', async () => {
    const { sent, isClosed } = await open(({ text, acceptWarnings }) => acceptWarnings ? saved(path, String(text))
      : text === 'wrong' ? { outcome: 'problems', errors: ['Line 1 is wrong'], warnings: [] }
        : { outcome: 'problems', errors: [], warnings: ['A comment is lost'] })
    await typeText(textarea(), 'wrong')
    await click(button('Save'))
    expect(screen()).toContain('Line 1 is wrong')
    expect(findButton('Save anyway')).toBeUndefined()
    await typeText(textarea(), 'odd')
    expect(screen()).not.toContain('Line 1 is wrong')
    await click(button('Save'))
    expect(screen()).toContain('A comment is lost')
    expect(isClosed()).toBe(false)
    await click(button('Save anyway'))
    expect(sent().pop()).toMatchObject({ text: 'odd', acceptWarnings: true })
    expect(isClosed()).toBe(true)
  })

  it('keeps the text when the file changed meanwhile, and overwrites only on request', async () => {
    let onDisk = file(path, '# Design')
    const { sent, isClosed } = await open(({ text, expectedHash }) => expectedHash === onDisk.hash ? saved(path, String(text)) : { outcome: 'conflict', file: onDisk }, () => onDisk)
    await typeText(textarea(), '# Mine')
    onDisk = file(path, '# Theirs', 'h9')
    await click(button('Save'))
    expect(isClosed()).toBe(false)
    expect(textarea().value).toBe('# Mine')
    expect(screen()).toContain('The file was changed after you started.')
    expect(button('Save')).toHaveProperty('disabled', true)
    await click(button('Keep my text'))
    await click(button('Save'))
    expect(sent().pop()).toMatchObject({ text: '# Mine', expectedHash: 'h9' })
  })

  it('brings unsaved text back after the dialog was closed', async () => {
    const { app } = await open(() => saved(path, ''))
    await typeText(textarea(), '# Half')
    await app.unmount()
    await open(() => saved(path, ''))
    expect(textarea().value).toBe('# Half')
    await click(button('Discard changes'))
    expect(textarea().value).toBe('# Design')
  })
})

const plan = (artifacts: Partial<ChangePlan['artifacts'][number]>[]) => ({
  artifacts: artifacts.map(artifact => ({ id: '', output: '', status: 'ready', requires: [], missing: [], files: [], ...artifact })),
}) as unknown as ChangePlan

const source = {
  change: 'add-tides', is_archived: false, documents: [file(`${folder}proposal.md`, 'Why')],
  capabilities: [{ id: 'forecast', delta: file(`${folder}specs/forecast/spec.md`, ''), base: null }],
} as unknown as ChangeSource
const standard = plan([
  { id: 'proposal', output: 'proposal.md', status: 'done', files: ['proposal.md'] },
  { id: 'specs', output: 'specs/**/*.md', status: 'done', files: ['specs/forecast/spec.md'], requires: ['proposal'] },
  { id: 'design', output: 'design.md', requires: ['proposal'] },
  { id: 'tasks', output: 'tasks.md', status: 'blocked', requires: ['specs', 'design'] },
])

describe('documents of a change', () => {
  const open = async (canEdit = true) => {
    const opened: string[] = []
    const calls = mockCommands({
      inspect_open_spec: ({ report }) => report === 'artifact:specs:add-tides'
        ? JSON.stringify({ template: '## Purpose\n\nWhat it is for.\n\n## ADDED Requirements\n' }) : JSON.stringify({ template: `Template of ${String(report)}` }),
      read_planning_file: () => null,
      read_main_specs: () => ['forecast', 'harbor/berths'].map(id => ({ id, file: file(`openspec/specs/${id}/spec.md`, '') })),
      save_planning_file: ({ path, text }) => saved(String(path), String(text)),
    })
    await renderApp(<ChangeDocuments project={project} source={source} plan={standard} canEdit={canEdit} onOpen={path => opened.push(path)} />)
    return { opened, sent: () => calls.filter(call => call.command === 'save_planning_file').map(call => call.args) }
  }

  it('lists what is written and what is missing, and opens a file', async () => {
    const { opened } = await open(false)
    expect(screen()).toContain('Not written. Usually follows design.')
    await click(button('specs/forecast/spec.md'))
    expect(opened).toEqual(['specs/forecast/spec.md'])
    expect(findButton(/^(Edit|Create|New)/)).toBeUndefined()
  })

  it('creates a missing document from the template of its workflow', async () => {
    const { sent } = await open()
    await click(button('Create Design from template'))
    expect(textarea().value).toBe('Template of artifact:design:add-tides')
    await typeText(textarea(), '## Decisions')
    await click(button('Create file'))
    expect(sent()).toEqual([{ projectPath: project, path: `${folder}design.md`, text: '## Decisions', expectedHash: null, acceptWarnings: false }])
  })

  it('writes a delta for an existing spec without a purpose', async () => {
    const { sent } = await open()
    await click(button('New delta spec'))
    expect([...field('Spec').options].filter(option => option.disabled).map(option => option.value)).toEqual(['forecast'])
    await choose(field('Spec'), 'harbor/berths')
    await click(button('Continue'))
    expect(textarea().value).toBe('## ADDED Requirements\n')
    await click(button('Create file'))
    expect(sent()[0]?.path).toBe(`${folder}specs/harbor/berths/spec.md`)
  })

  it('checks the name of a new spec and keeps the purpose', async () => {
    await open()
    await click(button('New delta spec'))
    await typeText(field('Name of the new spec'), 'Tide Table')
    expect(button('Continue')).toHaveProperty('disabled', true)
    await typeText(field('Name of the new spec'), 'tides/table')
    await click(button('Continue'))
    expect(textarea().value).toContain('## Purpose')
  })
})

const details: ChangeDetails = {
  schema: 'spec-driven', preset: '', created: '2026-12-01', goal: 'Show tides', affected_areas: ['forecast'], retire_capabilities: [], skip_specs: false, initiative_store: '', initiative_id: '',
}

describe('details of a change', () => {
  it('shows and saves every field of the file', async () => {
    const path = `${folder}.openspec.yaml`
    let isClosed = false
    const calls = mockCommands({
      get_change_details: () => ({ path, file: file(path, 'schema: spec-driven'), form: details, problem: null, other: ['x-owner'] }),
      list_workflow_schemas: () => [{ name: 'spec-driven', description: '', artifacts: [] }, { name: 'quick-fix', description: '', artifacts: [] }],
      save_change_details: () => saved(path, ''),
    })
    await renderApp(<ChangeDetailsDialog project={project} change="add-tides" onClose={() => { isClosed = true }} />)
    await settle()
    expect(screen()).toContain('Also in this file: x-owner.')
    expect(field('Goal').value).toBe('Show tides')
    expect(button('Save details')).toHaveProperty('disabled', true)
    await choose(field('Workflow'), 'quick-fix')
    await click(button('Add area to Affected areas'))
    await typeText(document.querySelector<HTMLTextAreaElement>('[aria-label="Affected areas: area 2"]')!, 'berths')
    await click(button('Save details'))
    expect(calls.find(call => call.command === 'save_change_details')?.args).toEqual({
      projectPath: project, change: 'add-tides', form: { ...details, schema: 'quick-fix', affected_areas: ['forecast', 'berths'] }, expectedHash: 'h1', acceptWarnings: false,
    })
    expect(isClosed).toBe(true)
  })
})

describe('project configuration', () => {
  const path = 'openspec/config.yaml'
  const settings: ProjectSettings = { schema: 'spec-driven', context: 'Offline first', rules: [{ document: 'proposal', rules: ['Be short'] }], apply_guidance: [], archive_guidance: [] }
  const open = async (form: ProjectSettings | null, save: () => PlanningSave = () => saved(path, '')) => {
    const calls = mockCommands({
      get_project_settings: () => ({ path, file: file(path, 'schema: ['), form, problem: form ? null : 'Line 1: the list is not closed.', other: [] }),
      list_workflow_schemas: () => [{ name: 'spec-driven', description: '', artifacts: ['proposal', 'design'] }],
      save_project_settings: save,
      read_planning_file: () => file(path, 'schema: ['),
    })
    await renderApp(<ProjectConfiguration project={project} />)
    await settle()
    return () => calls.filter(call => call.command === 'save_project_settings').map(call => call.args)
  }

  it('edits the workflow, the context and the rules in a form', async () => {
    const sent = await open(settings)
    await typeText(field('Context'), 'Works on phones')
    expect([...field('Document').options].map(option => option.value)).toEqual(['design'])
    await click(button('Add rules'))
    await typeText(document.querySelector<HTMLTextAreaElement>('[aria-label="design: rule 1"]')!, 'Name the risks')
    await click(button('Remove rule 1 of proposal'))
    await click(button('Check and save'))
    expect(sent()[0]).toEqual({
      projectPath: project, expectedHash: 'h1', acceptWarnings: false,
      form: { ...settings, context: 'Works on phones', rules: [{ document: 'design', rules: ['Name the risks'] }] },
    })
    expect(screen()).toContain('Saved.')
  })

  it('keeps the form when OpenSpec refuses it or the file changed', async () => {
    const answers: PlanningSave[] = [{ outcome: 'problems', errors: ['There is no workflow “x”'], warnings: [] }, { outcome: 'conflict', file: file(path, 'other') }]
    await open(settings, () => answers.shift()!)
    await typeText(field('Context'), 'New')
    await click(button('Check and save'))
    expect(screen()).toContain('There is no workflow “x”')
    await click(button('Check and save'))
    expect(screen()).toContain('The file was changed in the meantime')
    expect(field('Context').value).toBe('New')
    await click(button('Load the file'))
    expect(field('Context').value).toBe('Offline first')
  })

  it('opens a file that the form cannot show as text', async () => {
    await open(null)
    expect(screen()).toContain('Line 1: the list is not closed.')
    await click(button('Edit as text'))
    expect(textarea().value).toBe('schema: [')
  })
})

describe('workflows', () => {
  const workflow = (name: string, source: string): WorkflowDefinition => ({
    name, source, description: `About ${name}`, folder: `/x/${name}`, is_default: source === 'project', hides: [], tasks: 'tasks.md', problem: null,
    documents: [{ id: 'tasks', description: 'Steps', output: 'tasks.md', template: 'tasks.md', requires: ['specs'] }],
    files: [file(source === 'project' ? `openspec/schemas/${name}/schema.yaml` : 'schema.yaml', `name: ${name}`)],
  })
  const open = async (home: Record<string, unknown> = { folder: project, store: null, is_chosen: false }) => {
    const calls = mockCommands({
      get_planning_home: () => ({ home, chosen: null, problem: null }),
      list_workflow_definitions: () => [workflow('spec-driven', 'package'), workflow('quick-fix', 'project')],
      read_planning_file: ({ path }) => String(path).endsWith('schema.yaml') ? file(String(path), 'name: quick-fix') : null,
      save_planning_file: ({ path, text }) => saved(String(path), String(text)),
      list_cli_commands: () => ({ program: 'openspec', version: '2.4.2', commands: [{
        path: ['schema', 'init'], group: 'Workflows', title: 'New workflow', description: 'Creates a workflow.', usage: 'openspec schema init', examples: [], risk: 'change', mode: 'run', why: '', scope: 'project',
        json: false, passthrough: false, view: null, note: null, secret_flags: [], needs: [], args: [{ name: 'name', required: true, many: false }],
        flags: ['description', 'artifacts', 'default', 'no-default'].map(name => ({ name, short: null, kind: name.endsWith('default') ? 'switch' : 'text', many: false, value_name: null, default: null, help: '', risk: null, mode: null, choices: [] })),
      }] }),
      preview_cli_command: () => ({ command: 'openspec schema init', folder: project, host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't' }),
    })
    await renderApp(<Workflows project={project} />)
    await settle()
    return calls
  }

  it('shows documents and templates, and edits only workflows of the project', async () => {
    const calls = await open()
    expect(screen()).toContain('Template: tasks.md · After: specs')
    expect(screen()).toContain('name: spec-driven')
    expect(findButton('Edit schema.yaml of spec-driven')).toBeUndefined()
    await click(button('Edit schema.yaml of quick-fix'))
    await typeText(textarea(), 'name: quick-fix\nversion: 2')
    await click(button('Save'))
    expect(calls.find(call => call.command === 'save_planning_file')?.args).toMatchObject({ path: 'openspec/schemas/quick-fix/schema.yaml', text: 'name: quick-fix\nversion: 2' })
  })

  it('adds a template to a workflow', async () => {
    const calls = await open()
    await click(button('New template'))
    await typeText(field('Name'), 'test-plan')
    await click(button('Continue'))
    await click(button('Create file'))
    expect(calls.find(call => call.command === 'save_planning_file')?.args.path).toBe('openspec/schemas/quick-fix/templates/test-plan.md')
  })

  it('creates a workflow with the chosen name, documents and default', async () => {
    const calls = await open()
    await click(button('New workflow'))
    await typeText(field('Name'), 'quick-fix')
    expect(screen()).toContain('There is a workflow with this name already.')
    await typeText(field('Name'), 'docs-only')
    await typeText(field('Description'), 'For texts')
    await click(field('Design'))
    await click(field('Use it for new changes'))
    await click(button('Review…'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({ request: {
      command: ['schema', 'init'], args: [['docs-only']],
      flags: [{ name: 'description', values: ['For texts'] }, { name: 'artifacts', values: ['proposal,specs,tasks'] }, { name: 'default', values: [] }],
    } })
  })

  it('names the store of the project and runs commands there', async () => {
    const calls = await open({ folder: '/stores/team', store: 'team', is_chosen: false })
    expect(screen()).toContain('In the store team, /stores/team')
    await click(button('New workflow'))
    await typeText(field('Name'), 'docs-only')
    await click(button('Review…'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({ request: { project_path: '/stores/team' } })
  })
})
