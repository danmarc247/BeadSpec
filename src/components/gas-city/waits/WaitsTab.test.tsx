// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { GasCityList, LoopRow, WaitRow } from '../../../bindings'
import gc from '../../../../src-tauri/src/cli/gc.json'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import running from '../fixtures/running.json'
import { CityContext } from '../shared/cityContext'
import { WaitsTab } from './WaitsTab'

const { cities: [city], gc: install } = running.list_gas_cities as GasCityList
const info = running.get_city_convoy.info
const bead = (id: string, title: string | null = null) => ({ id, title, status: null, issue_type: null, project_path: null, rig: null })
const loop = (id: string, rest: Partial<LoopRow>): LoopRow => ({
  bead: bead(id, `Loop ${id}`), state: 'active', iteration: '1/5', gate: 'manual', formula: 'check', target: 'web/worker', rig: null, reason: null, updated_at: null, retry_of: null, ...rest,
})
const wait = (id: string, rest: Partial<WaitRow>): WaitRow => ({
  id, session: `worker-${id}`, session_id: null, state: 'pending', issues: [bead('w-1'), bead('w-2')], any: false, note: null, created_at: null, expires_at: null, ...rest,
})

async function open(loops: LoopRow[], waits: WaitRow[], state: typeof city.state = 'running') {
  const calls = mockCommands({
    list_city_loops: () => ({ info, loops, total: loops.length, truncated: false }),
    list_city_waits: () => ({ info, waits, total: waits.length, truncated: false }),
    list_cli_commands: () => gc,
    preview_cli_command: () => ({ command: 'gc …', folder: '/city', host: null, risk: 'cost', mode: 'run', asks: true, notes: [], token: 't1' }),
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: 'ok', truncated: false }),
  })
  const { host } = await renderApp(
    <HashStateProvider>
      <CityContext.Provider value={{ city: { ...city, state }, gc: install, dashboardUrl: null, consent: 'none', project: null, allow: () => {}, openTab: () => {} }}>
        <WaitsTab />
      </CityContext.Provider>
    </HashStateProvider>,
  )
  await settle()
  const request = () => calls.filter(call => call.command === 'preview_cli_command').pop()?.args.request
  return { host, calls, request }
}

afterEach(cleanupApps)

describe('waits and loops', () => {
  it('names the reason of an ended loop and starts it again with a new limit', async () => {
    const { host, request } = await open([loop('l1', { state: 'terminated', reason: 'no_convergence', iteration: '5/5', rig: 'web' })], [])
    expect(host.textContent).toContain('the limit was reached and the check did not pass')
    expect(host.textContent).toContain('No loop is running.')
    await click(button('Retry… Loop l1'))
    await settle()
    const dialog = document.querySelector('[role=dialog]')!
    expect(dialog.textContent).toContain('can cost money')
    await type(dialog.querySelector('input')!, '3')
    await click(button('Review…'))
    await settle()
    expect(request()).toMatchObject({ command: ['converge', 'retry'], args: [['l1']], flags: [{ name: 'max-iterations', values: ['3'] }], rig: 'web' })
  })

  it('offers a decision only where the loop waits for one', async () => {
    const { host } = await open([loop('l1', { state: 'waiting_manual' }), loop('l2', {})], [])
    const names = [...host.querySelectorAll('button')].map(element => element.getAttribute('aria-label'))
    expect(names).toEqual(expect.arrayContaining(['Approve… Loop l1', 'Run next iteration… Loop l1', 'Stop loop… Loop l1', 'Stop loop… Loop l2']))
    expect(names).not.toContain('Approve… Loop l2')
  })

  it('ends and cancels a wait', async () => {
    const { host, request } = await open([], [wait('a', { any: true }), wait('b', { state: 'canceled' })])
    expect(host.textContent).toContain('Waits for one of')
    expect(host.textContent).toContain('1 ended wait')
    await click(button('Continue now… worker-a'))
    await settle()
    expect(document.querySelector('[role=dialog]')!.textContent).toContain('can cost money')
    expect(request()).toMatchObject({ command: ['wait', 'ready'], args: [['a']] })
    await click(button('Cancel'))
    await click(button('Cancel wait… worker-a'))
    await settle()
    expect(request()).toMatchObject({ command: ['wait', 'cancel'], args: [['a']] })
  })

  it('reads nothing while the city is off', async () => {
    const { host, calls } = await open([], [], 'stopped')
    expect(calls).toEqual([])
    expect(host.textContent).toContain('running city')
  })
})
