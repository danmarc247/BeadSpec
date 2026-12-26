// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import catalogue from '../../../../src-tauri/src/cli/openspec.json'
import type { OpenSpecPlaces, PlanningHomeState } from '../../../bindings'
import * as governance from '../../../lib/projectGovernance'
import { useCliRuns } from '../../../stores/cliRuns'
import { useWorksetTools } from '../../../stores/worksetTools'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { StoreBanner, StoreLine } from '../PlanningStore'
import { StoreControls } from '../StoreControls'

vi.mock('../../../lib/projectGovernance', { spy: true })

const project = '/home/dev/code/harbor'
const PLACES: OpenSpecPlaces = {
  stores: [{ id: 'plans', folder: '/srv/plans' }, { id: 'standards', folder: '/srv/standards' }],
  worksets: [{ name: 'all', tool: 'code', members: [{ name: 'harbor', path: project }] }],
  tools: [
    { id: 'code', label: 'VS Code', problem: null },
    { id: 'zed', label: 'Zed', problem: null },
    { id: 'claude', label: 'Claude Code', problem: 'It is switched off.' },
  ],
  tools_problem: null,
}
const own: PlanningHomeState = { home: { folder: project, store: null, is_chosen: false }, chosen: null, problem: null }
const inPlans: PlanningHomeState = { home: { folder: '/srv/plans', store: 'plans', is_chosen: true }, chosen: 'plans', problem: null }

function setup(handlers: Parameters<typeof mockCommands>[0] = {}) {
  let state = own
  return mockCommands({
    read_open_spec_places: () => PLACES,
    get_planning_home: () => state,
    choose_planning_store: ({ store }) => (state = store === null ? own : inPlans),
    list_cli_commands: () => catalogue,
    preview_cli_command: ({ request }) => ({
      command: `openspec ${(request as { command: string[] }).command.join(' ')}`, folder: project, host: null, risk: 'destructive', mode: 'run', asks: true, notes: [], token: 't',
    }),
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: 'Done', truncated: false }),
    ...handlers,
  })
}
const dialog = () => document.querySelector('[role=dialog]')!
const row = (name: string) => [...document.querySelectorAll('li')].find(item => item.querySelector('p')?.textContent?.startsWith(name))!
const inRow = (name: string, label: string) => [...row(name).querySelectorAll('button')].find(item => item.textContent === label)!

beforeEach(() => {
  useCliRuns.setState({ runs: [] })
  useWorksetTools.setState({ used: {}, last: null })
})
afterEach(async () => {
  await cleanupApps()
  vi.restoreAllMocks()
})

describe('stores', () => {
  it('works in a chosen store and goes back to the project', async () => {
    const calls = setup()
    await renderApp(<><StoreBanner project={project} onManage={() => {}} /><StoreControls project={project} /></>)
    await settle()
    expect(document.body.textContent).not.toContain('You are working in the store')
    await click(inRow('plans', 'Work in this store'))
    await settle()
    expect(document.body.textContent).toContain('You are working in the store plans')
    expect(row('plans').textContent).toContain('In use here')
    await click(button('Leave this store'))
    await settle()
    expect(document.body.textContent).not.toContain('You are working in the store')
    expect(calls.filter(call => call.command === 'choose_planning_store').map(call => call.args)).toEqual([
      { projectPath: project, store: 'plans' }, { projectPath: project, store: null },
    ])
  })

  it('deletes a store with its folder only after its name was typed', async () => {
    const calls = setup()
    await renderApp(<StoreControls project={project} />)
    await settle()
    await click(inRow('plans', 'Delete with folder…'))
    await settle()
    expect(dialog().textContent).toContain('/srv/plans')
    expect(button('Run command').hasAttribute('disabled')).toBe(true)
    await type(dialog().querySelector('input')!, 'plan')
    expect(button('Run command').hasAttribute('disabled')).toBe(true)
    await type(dialog().querySelector('input')!, 'plans')
    await click(button('Run command'))
    await settle()
    expect(calls.find(call => call.command === 'run_cli_command')?.args).toMatchObject({
      request: { command: ['store', 'remove'], args: [['plans']], flags: [{ name: 'yes', values: [] }] },
    })
  })

  it('creates a store in a chosen folder, with a remote address and without Git', async () => {
    const calls = setup({ pick_folder: () => '/srv/new' })
    await renderApp(<StoreControls project={project} />)
    await settle()
    await click(button('Create a store…'))
    await settle()
    await click(button('Review…'))
    expect(dialog().textContent).toContain('Enter or choose “Id” and “Path” first.')
    expect(dialog().textContent).not.toContain('Id (optional)')
    const [id, , remote] = dialog().querySelectorAll<HTMLInputElement>('input[type=text]')
    await type(id, 'new')
    await click(button('Choose folder…'))
    await settle()
    await type(remote, 'https://example.org/plans.git')
    await click(dialog().querySelector('input[type=checkbox]')!)
    await click(button('Review…'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({
      request: {
        command: ['store', 'setup'], args: [['new']],
        flags: [{ name: 'path', values: ['/srv/new'] }, { name: 'no-init-git', values: [] }, { name: 'remote', values: ['https://example.org/plans.git'] }],
      },
    })
  })

  it('offers no folder dialog for a project on another computer', async () => {
    setup()
    // Such a project starts as View only.
    vi.mocked(governance.isProjectViewOnly).mockReturnValue(false)
    await renderApp(<StoreControls project="ssh://box/srv/app" />)
    await settle()
    await click(button('Create a store…'))
    await settle()
    expect(dialog().textContent).not.toContain('Choose folder…')
  })

  it('says why a store cannot be read', async () => {
    setup({ get_planning_home: () => ({ home: null, chosen: null, problem: 'Unknown store. Register it.' }) })
    await renderApp(<><StoreBanner project={project} onManage={() => {}} /><StoreLine project={project} /></>)
    await settle()
    expect(document.querySelector('[role=alert]')!.textContent).toContain('Unknown store. Register it.')
  })
})

describe('worksets', () => {
  const pick = async (value: string) => {
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Program for all"]')!
    await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await settle()
    return select
  }

  it('opens with the saved program, and remembers another one', async () => {
    const calls = setup()
    const first = await renderApp(<StoreControls project={project} />)
    await settle()
    const select = await pick('zed')
    expect(select.querySelector<HTMLOptionElement>('option[value=claude]')!.disabled).toBe(true)
    expect(document.body.textContent).toContain('It is switched off.')
    await first.unmount()

    await renderApp(<StoreControls project={project} />)
    await settle()
    expect(document.querySelector<HTMLSelectElement>('select')!.value).toBe('zed')
    await click(inRow('all', 'Open…'))
    await settle()
    const preview = () => calls.filter(call => call.command === 'preview_cli_command').slice(-1)[0]?.args
    expect(preview()).toMatchObject({ request: { command: ['workset', 'open'], args: [['all']], flags: [{ name: 'tool', values: ['zed'] }] } })
    await click(button('Cancel'))
    await pick('code')
    await click(inRow('all', 'Open…'))
    await settle()
    expect(preview()).toMatchObject({ request: { flags: [] } })
  })

  it('starts a new workset with the project itself', async () => {
    const calls = setup()
    await renderApp(<StoreControls project={project} />)
    await settle()
    await click(button('New workset…'))
    await settle()
    await type(dialog().querySelector('input[type=text]')!, 'fleet')
    await click(button('Review…'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({
      request: { command: ['workset', 'create'], args: [['fleet']], flags: [{ name: 'member', values: ['.'] }] },
    })
  })
})
