// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { GasCityList } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import gcCommands from '../../../../src-tauri/src/cli/gc.json'
import running from '../fixtures/running.json'
import { CityContext } from '../shared/cityContext'
import { FormulasTab } from './FormulasTab'

const { cities: [city], gc } = running.list_gas_cities as GasCityList
const info = running.get_city_convoy.info
const cityFormula = { name: 'review', description: 'Check changes', local: true, variables: [
  { name: 'strict', description: 'Reject warnings', default_value: 'false', required: false, choices: ['true', 'false'] },
] }

async function open(answer: (args: Record<string, unknown>) => unknown, stopped = false, more: Parameters<typeof mockCommands>[0] = {}, path = city.path) {
  const calls = mockCommands({ list_city_formulas: answer, ...more })
  const { host } = await renderApp(
    <HashStateProvider>
      <CityContext.Provider value={{
        city: { ...city, path, ...(stopped && { state: 'stopped' }) }, gc, dashboardUrl: null, consent: 'none',
        project: null, allow: () => {}, openTab: () => {},
      }}>
        <FormulasTab />
      </CityContext.Provider>
    </HashStateProvider>,
  )
  await settle()
  return { host, calls }
}

afterEach(cleanupApps)

describe('workflow formulas', () => {
  it('searches inputs and uses a separate catalogue for each rig', async () => {
    const { host, calls } = await open(({ rig }) => ({ info, formulas: rig ? [] : [cityFormula], total: rig ? 0 : 1 }))
    expect(host.textContent).toContain('Default: false')
    expect(host.textContent).toContain('Choices: true, false')
    const search = host.querySelector('input')!
    await type(search, 'strict')
    expect(host.textContent).toContain('Check changes')
    await type(search, 'unknown')
    expect(host.textContent).toContain('No formulas match this search.')
    await type(search, '')
    const select = host.querySelector('select')!
    await act(async () => {
      select.value = 'alpha'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
    expect(calls.filter(call => call.command === 'list_city_formulas').map(call => call.args.rig)).toEqual([null, 'alpha'])
    expect(host.textContent).toContain('No workflow formulas in this scope.')
    expect(host.textContent).not.toContain('Check changes')
  })

  it('changes no formula in a city that is View only, and says why', async () => {
    await open(() => ({ info, formulas: [cityFormula], total: 1 }), false, {}, 'ssh://box/city')
    for (const name of ['New formula…', 'Edit… review', 'Delete… review']) {
      expect(button(name)).toMatchObject({ disabled: true, title: expect.stringContaining('View only') })
    }
  })

  it('distinguishes an unavailable catalogue from an empty one', async () => {
    const { host } = await open(() => { throw 'Unsupported endpoint' })
    expect(host.textContent).toContain('Could not read formulas')
    expect(host.textContent).not.toContain('No workflow formulas')
  })

  const needy = { ...cityFormula, name: 'fix', variables: [{ name: 'branch', description: 'Where', default_value: null, required: true, choices: [] }] }
  const agent = (name: string, rig: string | null) => ({ name, rig, pool: null, housekeeping: false })
  const starting = {
    list_city_agents: () => ({ info, agents: [agent('mayor', null), agent('alpha/worker', 'alpha')], total: 2 }),
    preview_city_formula: () => ({ description: null, is_old_format: true, steps: [{ id: 'fix.a', title: 'Fix it', kind: 'task', after: [] }, { id: 'fix.b', title: 'Test it', kind: 'task', after: ['Fix it'] }] }),
    list_cli_commands: () => gcCommands,
    preview_cli_command: () => ({ command: 'gc …', folder: '/city', host: null, risk: 'cost', mode: 'run', asks: true, notes: [], token: 't1' }),
  }

  it('shows the steps with the given values before anything can be started', async () => {
    const { calls } = await open(() => ({ info, formulas: [needy], total: 1 }), false, starting)
    const asked = (command: string) => calls.filter(call => call.command === command).pop()?.args
    await click(button('Preview and start… fix'))
    await settle()
    expect(button('Preview steps')).toHaveProperty('disabled', true)
    await type(document.querySelector<HTMLInputElement>('[role=dialog] input')!, 'main')
    await click(button('Preview steps'))
    await settle()
    expect(asked('preview_city_formula')).toMatchObject({ rig: null, target: 'mayor', formula: { name: 'fix', vars: { branch: 'main' } } })
    expect(document.querySelector('[role=dialog] ol')!.textContent).toBe('Fix itTest itAfter Fix it')

    expect(document.querySelector('[role=dialog]')!.textContent).toContain('This formula has the first format')

    await click(button('Start…'))
    await settle()
    expect(document.querySelector('[role=dialog]')!.textContent).toContain('can cost money')
    expect(asked('preview_cli_command')!.request).toMatchObject({
      command: ['sling'], args: [['mayor'], ['fix']], flags: [{ name: 'formula', values: [] }, { name: 'var', values: ['branch=main'] }],
    })
    await click(button('Cancel'))
    await click(button('Create work items…'))
    await settle()
    expect(document.querySelector('[role=dialog]')!.textContent).toContain('can cost money')
    expect(asked('preview_cli_command')!.request).toMatchObject({ command: ['formula', 'cook'], args: [['fix']], flags: [{ name: 'var', values: ['branch=main'] }] })
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
  })

  it('shows the runs, and deletes only formulas of the city after a question', async () => {
    const { host, calls } = await open(() => ({ info, formulas: [cityFormula, { ...needy, local: false }], total: 2 }), false, {
      list_city_formula_runs: () => ({ info, available: true, runs: [], total: 0, truncated: false }), delete_city_formula: () => null,
    })
    await click(button('Show runs of review'))
    await settle()
    expect(host.textContent).toContain('has not run in the city itself yet')
    expect(findButton('Delete… fix')).toBeUndefined()
    await click(button('Delete… review'))
    expect(calls.some(call => call.command === 'delete_city_formula')).toBe(false)
    await click(button('Delete formula'))
    await settle()
    expect(calls.find(call => call.command === 'delete_city_formula')!.args).toEqual({ cityPath: city.path, name: 'review' })
  })

  it('does not request formulas from a stopped city', async () => {
    const { host, calls } = await open(() => null, true)
    expect(host.textContent).toContain('running local city')
    expect(calls.some(call => call.command === 'list_city_formulas')).toBe(false)
  })
})
