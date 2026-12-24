// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { GasCityList } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { cleanupApps, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import running from '../fixtures/running.json'
import { CityContext } from '../shared/cityContext'
import { FormulasTab } from './FormulasTab'

const { cities: [city], gc } = running.list_gas_cities as GasCityList
const info = running.get_city_convoy.info
const cityFormula = { name: 'review', description: 'Check changes', variables: [
  { name: 'strict', description: 'Reject warnings', default_value: 'false', required: false, choices: ['true', 'false'] },
] }

async function open(answer: (args: Record<string, unknown>) => unknown, stopped = false) {
  const calls = mockCommands({ list_city_formulas: answer })
  const { host } = await renderApp(
    <HashStateProvider>
      <CityContext.Provider value={{
        city: stopped ? { ...city, state: 'stopped' } : city, gc, dashboardUrl: null, consent: 'none',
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

  it('distinguishes an unavailable catalogue from an empty one', async () => {
    const { host } = await open(() => { throw 'Unsupported endpoint' })
    expect(host.textContent).toContain('Could not read formulas')
    expect(host.textContent).not.toContain('No workflow formulas')
  })

  it('does not request formulas from a stopped city', async () => {
    const { host, calls } = await open(() => null, true)
    expect(host.textContent).toContain('running local city')
    expect(calls.some(call => call.command === 'list_city_formulas')).toBe(false)
  })
})
