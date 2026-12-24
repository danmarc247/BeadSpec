// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ActionSettings, LifecycleAction, LifecycleSettings, OperationActions, PlanningSave } from '../../../bindings'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { Lifecycle } from '../Lifecycle'
import { ChangeActions, SkippedActions } from '../LifecycleActions'

const PROJECT = '/projects/harbor'
const SAVED: PlanningSave = { outcome: 'saved', file: { path: 'openspec/config.yaml', text: '', hash: 'f2' } }
const SETTINGS: LifecycleSettings = {
  own: { actions: [
    { id: 'run-the-tests', title: 'Run the tests', description: 'All of them.', instructions: 'Run them.' },
    { id: 'tell-the-office', title: 'Tell the office', description: '', instructions: 'Write two sentences.' },
    { id: 'spare', title: '', description: '', instructions: 'Later.' },
  ],
  triggers: [
    { hook: 'change.archive.before', action: 'run-the-tests', mode: 'auto' },
    { hook: 'change.archive.before', action: 'tell-the-office', mode: 'suggest' },
  ] },
  hash: 'f1',
  presets: [{ preset: 'team', hooks: [{ hook: 'change.apply.completed', actions: [{ id: 'review', mode: 'suggest', title: 'Review the code', description: null, instructions: 'Review it.' }] }], problem: null }],
  problem: null,
}
const action = (id: string, title: string): LifecycleAction => ({ id, title, mode: 'auto', description: null, instructions: `Do ${id}.` })
const none: OperationActions = { before: [], completed: [], problem: null }

async function open(settings = SETTINGS, save: (args: Record<string, unknown>) => PlanningSave = () => SAVED) {
  let now = settings
  const calls = mockCommands({
    read_lifecycle: () => now,
    save_lifecycle: args => { const result = save(args); if (result.outcome === 'saved') now = { ...now, own: args.form as ActionSettings }; return result },
  })
  const { host } = await renderApp(<Lifecycle project={PROJECT} onBusy={() => {}} />)
  await settle()
  return { host, saved: () => calls.filter(call => call.command === 'save_lifecycle').map(call => call.args as { form: ActionSettings; expectedHash: string; acceptWarnings: boolean }) }
}
const labelled = <T extends HTMLElement>(label: string) => {
  const found = [...document.querySelectorAll('label')].find(element => element.textContent?.startsWith(label))!
  return document.getElementById(found.htmlFor) as T
}

afterEach(cleanupApps)

describe('Lifecycle', () => {
  it('lists the actions by step, those without a step and those of the presets', async () => {
    const { host } = await open()
    expect([...host.querySelectorAll('h3')].map(title => title.textContent)).toEqual(['Before a change is archived', 'At no step', 'From the preset “team”'])
    expect(host.textContent).toContain('Runs without asking')
    expect(host.textContent).toContain('Review the code')
    expect(host.textContent).toContain('spare')
  })

  it('adds an action with an ID made from the title', async () => {
    const { host, saved } = await open({ ...SETTINGS, own: { actions: [], triggers: [] }, presets: [] })
    expect(host.textContent).toContain('This project defines no actions.')
    await click(button('Add action…'))
    await click(button('Save action'))
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Enter a title.')
    await type(labelled<HTMLInputElement>('Title'), 'Tell the office')
    await type(labelled<HTMLTextAreaElement>('Instructions for the agent'), 'Write two sentences.')
    await click(button('Save action'))
    await settle()
    expect(saved()).toEqual([{
      projectPath: PROJECT, expectedHash: 'f1', acceptWarnings: false,
      form: {
        actions: [{ id: 'tell-the-office', title: 'Tell the office', description: '', instructions: 'Write two sentences.' }],
        triggers: [{ hook: 'change.archive.completed', action: 'tell-the-office', mode: 'suggest' }],
      },
    }])
    expect(host.textContent).toContain('After a change is archived')
  })

  it('changes the order, and deletes only after a second click', async () => {
    const { saved } = await open()
    await click(button('Move Tell the office up'))
    await settle()
    expect(saved()[0].form.triggers.map(trigger => trigger.action)).toEqual(['tell-the-office', 'run-the-tests'])
    await click(button('Edit Run the tests'))
    await click(button('Delete…'))
    expect(saved()).toHaveLength(1)
    await click(button('Delete it for good'))
    await settle()
    expect(saved()[1].form.actions.map(({ id }) => id)).toEqual(['tell-the-office', 'spare'])
    expect(saved()[1].form.triggers).toHaveLength(1)
  })

  it('keeps the form open when OpenSpec refuses the new actions', async () => {
    const { host } = await open(SETTINGS, () => ({ outcome: 'problems', errors: ['Unknown mode nope'], warnings: [] }))
    await click(button('Edit Run the tests'))
    await type(labelled<HTMLInputElement>('Title'), 'Run all tests')
    await click(button('Save action'))
    await settle()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Unknown mode nope')
    expect(labelled<HTMLInputElement>('Title').value).toBe('Run all tests')
  })
})

describe('saving over a file that needs a look', () => {
  it('saves in spite of a warning only after a click', async () => {
    const { host, saved } = await open(SETTINGS, ({ acceptWarnings }) => (acceptWarnings ? SAVED : { outcome: 'problems', errors: [], warnings: ['Comments inside “lifecycle” will be removed.'] }))
    await click(button('Move Tell the office up'))
    await settle()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Comments inside')
    await click(button('Save anyway'))
    await settle()
    expect(saved().map(({ acceptWarnings }) => acceptWarnings)).toEqual([false, true])
    expect(saved()[1].form).toEqual(saved()[0].form)
    expect(host.querySelector('[role=alert]')).toBeNull()
  })

  it('says when the configuration changed meanwhile', async () => {
    const { host } = await open(SETTINGS, () => ({ outcome: 'conflict', file: null }))
    await click(button('Move Tell the office up'))
    await settle()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('nothing was saved')
  })
})

describe('the actions of a change', () => {
  it('shows what an agent does at the steps ahead', async () => {
    mockCommands({
      list_lifecycle_actions: ({ operation }) => (operation as { operation: string }).operation === 'archive' ? { ...none, before: [action('tests', 'Run the tests')] } : none,
    })
    const { host } = await renderApp(<ChangeActions project={PROJECT} change="tides" />)
    await settle()
    expect(host.textContent).toContain('Actions for agents')
    expect(host.textContent).toContain('Before a change is archived')
    expect(host.textContent).not.toContain('Before the tasks')
  })

  it('shows nothing without actions, and the reason when they cannot be read', async () => {
    let problem: string | null = null
    mockCommands({ list_lifecycle_actions: () => ({ ...none, problem }) })
    const empty = await renderApp(<ChangeActions project={PROJECT} change="tides" />)
    await settle()
    expect(empty.host.textContent).toBe('')
    problem = 'Unknown mode nope'
    const broken = await renderApp(<ChangeActions project={PROJECT} change="boats" />)
    await settle()
    expect(broken.host.textContent).toContain('OpenSpec cannot use the actions. Unknown mode nope')
  })

  it('names the actions that BeadSpec+ leaves out', async () => {
    const { host } = await renderApp(<SkippedActions operation="archive" actions={{ ...none, before: [action('tests', 'Run the tests')] }} />)
    expect(host.textContent).toContain('BeadSpec+ does not run the actions')
    expect(host.textContent).toContain('Run the tests (before a change is archived)')
  })
})
