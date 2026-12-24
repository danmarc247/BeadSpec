// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { BeadLink, ConvoyRow, GasCityContext } from '../../../bindings'
import gc from '../../../../src-tauri/src/cli/gc.json'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { closeCityDispatch, closeConvoyRequest, openConvoyRequest, useCityDispatch } from '../../../stores/cityDispatch'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import type { GasCityList } from '../../../bindings'
import running from '../fixtures/running.json'
import { CityContext } from '../shared/cityContext'
import { convoyTitle } from './convoyDraft'
import { CreateConvoyDialog } from './CreateConvoy'
import { Unassigned } from './Unassigned'

const PROJECT = '/work/web'
const context: GasCityContext = {
  project_path: PROJECT, remote: false, role: 'rig', problems: [], matches: [{ city_name: 'port', city_path: '/work/port', rig_name: 'web', registered: true }],
}
const { cities: [city], gc: install } = running.list_gas_cities as GasCityList
const info = running.get_city_convoy.info
const bead = (id: string, title: string | null = null): BeadLink => ({ id, title, status: null, issue_type: null, project_path: PROJECT, rig: 'web' })
const dialog = () => document.querySelector('[role=dialog]')

beforeEach(() => useProjectStore.setState({ activeProject: PROJECT, activeProjectId: 'web', connecting: null }))
afterEach(async () => { closeConvoyRequest(); closeCityDispatch(); await cleanupApps() })

describe('creating a convoy', () => {
  const field = (label: string) => [...document.querySelectorAll('label')].find(element => element.textContent?.startsWith(label))!.control as HTMLInputElement

  it('passes the chosen issues and settings on, and asks before it runs', async () => {
    const calls = mockCommands({
      get_gas_city_context: () => context, list_cli_commands: () => gc,
      preview_cli_command: () => ({ command: 'gc convoy create', folder: '/work/port', host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't1' }),
      run_cli_command: () => ({ end: 'finished', exit_code: 0, output: '{"convoy_id":"w-9"}', truncated: false }),
    })
    await renderApp(<HashStateProvider><CreateConvoyDialog /></HashStateProvider>)
    await act(async () => openConvoyRequest({ project: PROJECT, city: null, issues: [{ id: 'w-1', title: 'Login' }, { id: 'w-2', title: 'Logout' }] }))
    await settle()
    expect(field('Name').value).toBe('Login')
    await click(button('Leave out w-2'))
    await type(field('Target branch'), 'feat/login')
    await act(async () => { const merge = field('Merge method'); merge.value = 'mr'; merge.dispatchEvent(new Event('change', { bubbles: true })) })
    await click(field('Keep open'))
    await click(button('Review…'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args.request).toMatchObject({
      command: ['convoy', 'create'], args: [['Login'], ['w-1']], city_path: '/work/port', rig: 'web',
      flags: [{ name: 'merge', values: ['mr'] }, { name: 'owned', values: [] }, { name: 'target', values: ['feat/login'] }],
    })
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
    await click(button('Cancel'))
    expect(field('Target branch').value).toBe('feat/login')
    await click(button('Review…'))
    await settle()
    await click(button('Run command'))
    await settle()
    await click(button('Close'))
    expect(dialog()).toBeNull()
  })

  it('says when the project has no city', async () => {
    mockCommands({ get_gas_city_context: () => ({ ...context, matches: [] }) })
    await renderApp(<HashStateProvider><CreateConvoyDialog /></HashStateProvider>)
    await act(async () => openConvoyRequest({ project: PROJECT, city: null, issues: [] }))
    await settle()
    expect(dialog()!.textContent).toContain('web is not part of a city')
    expect(button('Review…')).toHaveProperty('disabled', true)
  })
})

it('lists the issues without an agent and sends them within their convoy', async () => {
  mockCommands({ list_city_stranded: () => ({ info, total: 2, truncated: false, issues: [
    { convoy: bead('w-c1'), issue: bead('w-1', 'Login') }, { convoy: bead('w-c1'), issue: bead('w-2', 'Logout') },
  ] }) })
  const convoys = [{ bead: bead('w-c1', 'Accounts') }] as ConvoyRow[]
  const { host } = await renderApp(
    <HashStateProvider>
      <CityContext.Provider value={{ city, gc: install, dashboardUrl: null, consent: 'none', project: null, allow: () => {}, openTab: () => {} }}><Unassigned convoys={convoys} /></CityContext.Provider>
    </HashStateProvider>,
  )
  await settle()
  expect(host.textContent).toContain('2 issues')
  await click(button('Send… Accounts'))
  expect(useCityDispatch.getState().request).toEqual({ project: PROJECT, change: null, issues: ['w-1', 'w-2'], title: 'Accounts', convoy: 'w-c1' })
})

it('names a convoy after the issue that it was made for', () => {
  expect(convoyTitle(bead('c', 'sling-w-1'))).toBe('Work on w-1')
  expect(convoyTitle(bead('c', 'input convoy for w-1'))).toBe('Work on w-1')
  expect(convoyTitle(bead('c'))).toBe('c')
})
