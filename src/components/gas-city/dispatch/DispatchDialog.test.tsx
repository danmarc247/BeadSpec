// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DispatchIssue, DispatchPlan, DispatchTargets, GasCityContext, SendResult } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { useProjectStore } from '../../../hooks/useProject'
import { closeCityDispatch, openCityDispatch } from '../../../stores/cityDispatch'
import { cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { DispatchDialog } from './DispatchDialog'

const PROJECT = '/work/web'
const CITY = '/work/port'
const issue = (id: string, more: Partial<DispatchIssue> = {}): DispatchIssue => ({
  id, title: `Title ${id}`, status: 'open', issue_type: 'task', priority: 2, assignee: null, state: 'ready', reason: null, waits_for: [], sent_to: null, ...more,
})
const plan: DispatchPlan = {
  more: 0,
  issues: [
    issue('w-1'), issue('w-2', { state: 'waits', waits_for: [{ id: 'w-1', title: 'Title w-1' }] }), issue('w-3'),
    issue('w-4', { state: 'left_out', reason: 'taken', assignee: 'ana' }),
  ],
}
const context: GasCityContext = {
  project_path: PROJECT, remote: false, role: 'rig', problems: [], matches: [{ city_name: 'port', city_path: CITY, rig_name: 'web', registered: true }],
}
const targets: DispatchTargets = {
  info: { city_name: 'port', city_path: CITY, state: 'running', source: 'api', partial: false, problems: [], needs_details: false },
  rig: 'web', city_suspended: false, rig_suspended: false,
  targets: [
    { name: 'web/builder', max: 3, running: 1, busy: 0, suspended: false, provider: 'Claude Code', permission_mode: 'Bypass permissions', effort: 'Max', unrestricted: true },
    { name: 'web/writer', max: 1, running: 0, busy: 0, suspended: true, provider: 'Codex', permission_mode: null, effort: null, unrestricted: false },
  ],
}
const SENT: SendResult = { outcome: 'sent', reason: null, message: null }

const text = () => document.body.textContent ?? ''
const choose = async (name: string) => {
  const radio = [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')].find(input => input.value === name)!
  await act(async () => radio.click())
}

async function open(more: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  const calls = mockCommands({
    get_gas_city_context: () => context,
    plan_city_dispatch: () => plan,
    get_dispatch_targets: () => targets,
    list_city_formulas: () => ({ info: targets.info, total: 1, formulas: [{
      name: 'review', description: 'Check the patch', variables: [
        { name: 'scope', required: true, description: 'Files to check', default_value: null, choices: ['changed', 'all'] },
      ],
    }] }),
    send_city_formula: () => SENT,
    create_city_convoy: () => 'w-cv1',
    send_issue_to_city: () => SENT,
    get_city_convoy: () => ({
      info: targets.info, bead: { id: 'w-cv1', title: 'Map', status: 'open', issue_type: 'convoy', project_path: PROJECT, rig: 'web' }, closed: 1, total: 3, truncated: false,
      members: ['w-1', 'w-2', 'w-3'].map((id, i) => ({
        bead: { id, title: id, status: ['closed', 'in_progress', 'open'][i], issue_type: 'task', project_path: PROJECT, rig: 'web' }, assignee: i === 1 ? 'web/builder-1' : null,
      })),
    }),
    ...more,
  })
  await renderApp(<HashStateProvider><DispatchDialog /></HashStateProvider>)
  await act(async () => openCityDispatch({ project: PROJECT, change: 'map', issues: [], title: 'map' }))
  await settle()
  const changes = () => calls.filter(({ command }) => /^(create_city_convoy|send_issue_to_city|send_city_formula)$/.test(command))
  return { calls, changes }
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  useProjectStore.setState({ activeProject: PROJECT, activeProjectId: 'web', connecting: null })
})
afterEach(async () => {
  closeCityDispatch()
  await cleanupApps()
})

describe('sending work to a city', () => {
  it('shows what will happen, and changes nothing before it is confirmed', async () => {
    const { changes } = await open()
    expect(document.activeElement?.textContent).toBe('Cancel')
    expect(text()).toContain('Starts after w-1')
    expect(text()).toContain('ana has it already.')
    expect((findButton('Send 3 issues') as HTMLButtonElement).disabled).toBe(true)
    expect(text()).toContain('Choose an agent first.')
    await choose('web/builder')
    expect(text()).toContain('your Claude Code account')
    expect(text()).toContain('can cost money')
    expect(text()).toContain('without asking')
    expect(text()).toContain('gc --city /work/port sling web/builder w-1 --no-convoy')
    expect(text()).not.toContain('paused.')
    await choose('web/writer')
    expect(text()).toContain('Web/writer is paused.')
    await click(findButton('Cancel')!)
    expect(changes()).toEqual([])
  })

  it('sends issues of a convoy without making another one, also for a project that is not open', async () => {
    const { changes } = await open()
    await act(async () => { closeCityDispatch(); useProjectStore.setState({ activeProject: '/work/other', activeProjectId: 'other' }) })
    await act(async () => openCityDispatch({ project: PROJECT, change: null, issues: ['w-1'], title: 'Map', convoy: 'w-cv9' }))
    await settle()
    await choose('web/builder')
    expect(text()).not.toContain('convoy create')
    await click(findButton(/^Send \d/)!)
    await settle()
    expect(changes().map(({ command }) => command)).not.toContain('create_city_convoy')
    expect(changes().length).toBeGreaterThan(0)
  })

  it('confirms a rig formula and requires its inputs before sending anything', async () => {
    const { changes, calls } = await open()
    await choose('web/builder')
    await settle()
    expect(calls.find(call => call.command === 'list_city_formulas')?.args).toEqual({ cityPath: CITY, rig: 'web' })
    const select = async (position: number, value: string) => {
      const field = document.querySelectorAll('select')[position]
      await act(async () => {
        field.value = value
        field.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    await select(0, 'review')
    const send = findButton('Send 3 issues with review') as HTMLButtonElement
    expect(send.disabled).toBe(true)
    expect(text()).toContain('Enter a value for scope.')
    await select(1, 'changed')
    expect(send.disabled).toBe(false)
    expect(text()).toContain('--on review --var scope=changed')
    expect(changes()).toEqual([])
    await click(send)
    await settle()
    expect(changes().map(call => call.command)).toEqual(['create_city_convoy', ...Array(3).fill('send_city_formula')])
    expect(changes()[1].args).toEqual({
      projectPath: PROJECT, cityPath: CITY, target: 'web/builder', issueId: 'w-1', formula: { name: 'review', vars: { scope: 'changed' } },
    })
  })

  it('preserves ordinary dispatch when the supervisor has no catalogue', async () => {
    const { changes } = await open({ list_city_formulas: () => { throw 'unsupported' } })
    await choose('web/builder')
    await settle()
    expect(text()).toContain('The formula list is unavailable.')
    await click(findButton('Send 3 issues')!)
    expect(changes().filter(call => call.command === 'send_issue_to_city')).toHaveLength(3)
  })

  it('sends the chosen issues one by one in one convoy, then follows them', async () => {
    const { changes } = await open()
    await choose('web/builder')
    await click(findButton('Send 3 issues')!)
    await settle()
    expect(changes().map(({ command, args }) => [command, args.issues ?? args.issueId])).toEqual([
      ['create_city_convoy', ['w-1', 'w-2', 'w-3']],
      ['send_issue_to_city', 'w-1'], ['send_issue_to_city', 'w-2'], ['send_issue_to_city', 'w-3'],
    ])
    await settle()
    expect(text()).toContain('3 of 3 issues sent to web/builder')
    expect(text()).toContain('Taken by web/builder-1')
    expect(text()).toContain('No agent has taken it yet.')
  })

  it('finds out what has arrived before it sends the rest', async () => {
    let first = true
    const { calls, changes } = await open({
      send_issue_to_city: ({ issueId }) => {
        if (issueId === 'w-1' || !first) return SENT
        if (issueId === 'w-3') first = false
        return { outcome: 'unsure', reason: null, message: 'sling: the supervisor took too long to answer' }
      },
      plan_city_dispatch: ({ change }) => change ? plan : { more: 0, issues: [issue('w-2', { sent_to: 'web/builder' }), issue('w-3')] },
    })
    await choose('web/builder')
    await click(findButton('Send 3 issues')!)
    await settle()
    expect(text()).toContain('1 of 3 issues sent')
    expect(text()).toContain('took too long to answer')
    const before = changes().length
    await click(findButton('Send the other 2 issues')!)
    await settle()
    expect(calls.filter(({ command }) => command === 'plan_city_dispatch')[1].args.issues).toEqual(['w-2', 'w-3'])
    // w-2 had arrived, and the convoy exists.
    expect(changes().slice(before).map(({ args }) => args.issueId)).toEqual(['w-3'])
    expect(text()).toContain('3 of 3 issues sent')
  })

  it('sends nothing when the convoy cannot be made', async () => {
    const { changes } = await open({ create_city_convoy: () => { throw 'convoys: getting bead "w-1": bead not found (404 Not Found)' } })
    await choose('web/builder')
    await click(findButton('Send 3 issues')!)
    await settle()
    expect(text()).toContain('No issue was sent')
    expect(text()).toContain('bead not found')
    expect(changes()).toHaveLength(1)
  })

  it('says why there is nothing to send to', async () => {
    await open({ get_gas_city_context: () => ({ ...context, role: 'none', matches: [] }) })
    expect(text()).toContain('web is not part of a city')
    expect(text()).toContain('gc rig add /work/web')
    expect((findButton('Send 3 issues') as HTMLButtonElement).disabled).toBe(true)
  })

  it('asks to start a city that does not run', async () => {
    const { calls } = await open({ get_dispatch_targets: () => ({ ...targets, targets: [], info: { ...targets.info, state: 'stopped' } }) })
    expect(text()).toContain('port is not running')
    expect(text()).toContain('gc start /work/port')
    expect(calls.some(({ command }) => command === 'send_issue_to_city')).toBe(false)
  })
})
