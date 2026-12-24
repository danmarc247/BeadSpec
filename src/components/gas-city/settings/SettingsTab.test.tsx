// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CitySettings, CitySummary, PackChange, SectionInfo } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { parseOptions } from '../../../demo/options'
import { createPackHandlers } from '../../../demo/packs'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { CityContext } from '../shared/cityContext'
import { SettingsTab } from './SettingsTab'

const CITY: CitySummary = { name: 'port-city', path: '/work/port-city', registered: true, state: 'stopped', rigs: [] }
const GC = { found: true, path: '/bin/gc', version: '1.5.3', note: null }
const INFO: SectionInfo = { city_name: 'port-city', city_path: CITY.path, state: 'stopped', source: 'files', partial: false, problems: [], needs_details: false }

const text = () => document.body.textContent ?? ''
const dialog = () => document.querySelector('[role="dialog"]')!
const until = (check: () => unknown) => vi.waitFor(async () => { await settle(); if (!check()) throw new Error('not yet') }, { timeout: 4_000 })
const field = (label: string) => [...dialog().querySelectorAll('label')].find(el => el.textContent === label)!.control as HTMLInputElement
const inDialog = (name: string) => [...dialog().querySelectorAll('button')].find(entry => entry.textContent === name)!

async function choose(label: string, value: string) {
  const select = field(label) as unknown as HTMLSelectElement
  const { act } = await import('react')
  await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })) })
}

async function show(city: Partial<CitySummary> = {}, change: (settings: CitySettings) => CitySettings = settings => settings) {
  const answers = createPackHandlers(parseOptions(new URLSearchParams()).packs, () => INFO)
  const calls = mockCommands({
    get_city_settings: ({ cityPath }) => change(answers.getCitySettings(cityPath as string) as CitySettings),
    preview_pack_change: ({ cityPath, change }) => answers.previewPackChange(cityPath as string, change as never),
    apply_pack_change: ({ cityPath, preview }) => answers.applyPackChange(cityPath as string, preview as string),
    undo_pack_change: ({ cityPath }) => answers.undoPackChange(cityPath as string),
  })
  const value = { city: { ...CITY, ...city }, gc: GC, dashboardUrl: null, project: null, consent: 'none' as const, allow: () => {}, openTab: () => {} }
  await renderApp(<HashStateProvider><CityContext.Provider value={value}><SettingsTab /></CityContext.Provider></HashStateProvider>)
  await settle()
  const asked = () => calls.filter(call => call.command === 'preview_pack_change').map(call => call.args.change as PackChange)
  return { asked, made: () => calls.filter(call => call.command === 'apply_pack_change').length }
}

beforeEach(() => useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null }))
afterEach(cleanupApps)

describe('the settings of a city', () => {
  it('shows the value, its file and the preset, and hides environment values', async () => {
    await show()
    const runtime = document.querySelector('[aria-label="Runtime"]')!.textContent
    expect(runtime).toContain('Runtimetmux on this computer')
    expect(runtime).toContain('Time to start an agent90s city.toml')
    expect(document.querySelector('[aria-label="Runtime, without a value"]')!.textContent).toContain('Wait before a nudge10s (preset)')
    expect(text()).toContain('env.HARBOR_TOKENHidden city.toml Patch')
  })

  it('saves only the changed setting, after a look at the file, with a way back', async () => {
    const { asked, made } = await show()
    await click(button('Change Runtime'))
    await click(inDialog('Show what changes'))
    expect(dialog().textContent).toContain('Change a setting first.')
    await type(field('Time to start an agent'), '2m')
    await click(inDialog('Show what changes'))
    await until(() => dialog().textContent!.includes('The file that changes'))
    expect(asked()).toEqual([{ kind: 'settings', title: 'Runtime', edits: [{ kind: 'values', values: [{ key: 'session.startup_timeout', value: '2m' }] }] }])
    expect(made()).toBe(0)
    // The form still has what was entered.
    await click(inDialog('Back'))
    expect(field('Time to start an agent').value).toBe('2m')
    await click(inDialog('Show what changes'))
    await until(() => inDialog('Save') && !inDialog('Save').disabled)
    await click(inDialog('Save'))
    await until(() => text().includes('Last change: Runtime changed'))
    expect(document.querySelector('[aria-label="Runtime"]')!.textContent).toContain('2m')
    await click(button('Undo'))
    await until(() => document.querySelector('[aria-label="Runtime"]')!.textContent!.includes('90s'))
  })

  it('asks for a confirmation before another runtime is used', async () => {
    await show()
    await click(button('Change Runtime'))
    await choose('Runtime', 'k8s')
    await click(inDialog('Show what changes'))
    await until(() => dialog().textContent!.includes('Sessions that already run stay in the old runtime'))
    expect(inDialog('Save').disabled).toBe(true)
    await click(dialog().querySelector<HTMLElement>('input[type=checkbox]')!)
    expect(inDialog('Save').disabled).toBe(false)
  })

  it('takes a script as the runtime', async () => {
    const { asked } = await show()
    await click(button('Change Runtime'))
    await choose('Runtime', 'exec:')
    await type(field('Script for: Runtime'), '/opt/runtime')
    await click(inDialog('Show what changes'))
    await settle()
    expect(asked()[0]).toMatchObject({ edits: [{ values: [{ key: 'session.provider', value: 'exec:/opt/runtime' }] }] })
  })

  it('refuses a setting that this version of Gas City does not have', async () => {
    const { made } = await show()
    await click(button('Change Event log'))
    await type(field('Copy of the event log'), '/logs/a')
    await click(inDialog('Show what changes'))
    await until(() => dialog().textContent!.includes('The installed version of Gas City does not have this setting'))
    expect(inDialog('Save')).toBeUndefined()
    expect(made()).toBe(0)
  })
})

describe('the storage', () => {
  it('warns that a move needs a second step, and offers it afterwards', async () => {
    const { asked } = await show()
    await click(button('Use a store of its own…'))
    await click(inDialog('Show what changes'))
    await until(() => dialog().textContent!.includes('the city does not start until its state has been moved'))
    expect(asked()[0]).toMatchObject({ edits: [{ kind: 'storage', path: '' }] })
    expect(inDialog('Save').disabled).toBe(true)
    await click(dialog().querySelector<HTMLElement>('input[type=checkbox]')!)
    await click(inDialog('Save'))
    await until(() => text().includes('Mail: sqlite-beads, .gc/store'))
    expect(button('Move the state now…')).toBeTruthy()
  })

  it('cannot be changed while the city runs', async () => {
    await show({ state: 'running' })
    expect(text()).toContain('Stop the city before you change its storage.')
    expect(findButton('Use a store of its own…')).toBeUndefined()
    expect(findButton('Change Storage')).toBeUndefined()
    expect(button('Show the storage')).toBeTruthy()
  })
})

describe('patches', () => {
  it('are changed, and an environment variable is taken out by its name', async () => {
    const { asked } = await show()
    await click(button('Change patch for Agent polecat in harbor'))
    await type(field('End after no activity'), '')
    await click(field('HARBOR_TOKEN'))
    await click(inDialog('Show what changes'))
    await settle()
    expect(asked()[0]).toMatchObject({ edits: [{
      kind: 'patch', place: { file: 'city.toml', kind: 'agent', at: 0, name: 'polecat', rig: 'harbor' }, values: [{ key: 'idle_timeout', value: null }, { key: 'env.HARBOR_TOKEN', value: null }],
    }] })
  })

  it('are added for an agent of a pack', async () => {
    const { asked } = await show()
    await click(button('Add a patch…'))
    await click(inDialog('Show what changes'))
    expect(dialog().textContent).toContain('Choose what the patch is about first.')
    await choose('Which one', 'polecat in the city and all rigs')
    await choose('Paused', 'true')
    await click(inDialog('Show what changes'))
    await until(() => inDialog('Save') && !inDialog('Save').disabled)
    expect(asked()[0]).toMatchObject({ edits: [{ kind: 'patch', place: { at: null, name: 'polecat', rig: '*' }, values: [{ key: 'suspended', value: 'true' }] }] })
    await click(inDialog('Save'))
    await until(() => document.querySelectorAll('[aria-label="Patches"] > li').length === 2)
  })

  it('are removed after a look at the file', async () => {
    const { made } = await show()
    await click(button('Remove patch for Agent polecat in harbor'))
    await until(() => dialog().textContent!.includes('The file that changes'))
    expect(made()).toBe(0)
    await click(inDialog('Save'))
    await until(() => text().includes('This city has no patches.'))
  })
})

it('can only be read for a city on another computer', async () => {
  await show({ state: 'remote', path: 'ssh://demo@harbor/work/port-city' })
  expect(text()).toContain('They can be changed on the computer of the city.')
  expect([...document.querySelectorAll('button')].map(entry => entry.textContent)).toEqual([])
})

it('names what Gas City does not accept', async () => {
  await show({}, settings => ({ ...settings, check: { ok: false, problems: ['patches: agent "x" not found'], warnings: ['old name'] } }))
  expect(text()).toContain('Gas City cannot use these settings.patches: agent "x" not found')
  expect(text()).toContain('One note:old name')
})
