// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CityState, GasCityList, GasCityMachine } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, field, findButton, pick, settle, type as typeText } from '../../../test/renderApp'
import { showCity } from '../../../test/showCity'
import running from '../fixtures/running.json'

const text = () => document.body.textContent ?? ''
const MACHINE: GasCityMachine = { running: true, version: '1.5.3', address: 'http://127.0.0.1:8372', installed: true, accounts: [], metrics: { state: 'disabled', reason: null, receiver: null }, problems: [] }
const preview = { command: 'gc …', folder: null, host: null, risk: 'destructive', mode: 'run', asks: true, notes: [], token: 't' }
const finished = { end: 'finished', exit_code: 0, output: 'Done', truncated: false }
const list = running.list_gas_cities as GasCityList
const noCity: GasCityList = { ...list, cities: [] }
const show = (machine: Partial<GasCityMachine> = {}, more: Record<string, unknown> = {}) =>
  showCity('computer', { inspect_gas_city_machine: { ...MACHINE, ...machine }, preview_cli_command: preview, run_cli_command: finished, ...more })
type Request = { command: string[]; args: string[][]; flags: { name: string; values: string[] }[] }
const asked = (calls: (command: string) => Record<string, unknown>[]) => {
  const all = calls('preview_cli_command')
  const { command, args, flags } = all[all.length - 1].request as Request
  return { command, args, flags: Object.fromEntries(flags.map(({ name, values }) => [name, values.join() || 'true'])) }
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
})
afterEach(async () => { await cleanupApps(); vi.useRealTimers() })

describe('the background service', () => {
  it('says before a stop that it ends the agents of all cities', async () => {
    const calls = await show()
    expect(findButton('Start…')).toBeUndefined()
    expect(findButton('Install…')).toBeUndefined()
    await click(button('Stop…'))
    await settle()
    expect(text()).toContain('All cities stop.')
    expect(asked(calls).command).toEqual(['supervisor', 'stop'])
    expect(calls('run_cli_command')).toEqual([])
    await click(button('Run command'))
    await settle()
    expect(calls('run_cli_command')).toHaveLength(1)
  })

  it('offers a start and an installation while it is off', async () => {
    const calls = await show({ running: false, installed: false, address: null })
    expect(findButton('Stop…')).toBeUndefined()
    expect(findButton('Uninstall…')).toBeUndefined()
    await click(button('Install…'))
    await settle()
    expect(text()).toContain('each time the computer starts')
    expect(asked(calls).command).toEqual(['supervisor', 'install'])
  })

  it('shows the last lines of the log', async () => {
    const calls = await show({}, { preview_cli_command: { ...preview, risk: 'read', asks: false } })
    await click(button('Show the log'))
    await settle()
    expect(asked(calls)).toMatchObject({ command: ['supervisor', 'logs'], flags: { lines: '200' } })
  })

  it('offers everything when its state is not known', async () => {
    await show({ running: null, installed: null })
    for (const name of ['Start…', 'Stop…', 'Install…', 'Uninstall…']) expect(findButton(name), name).toBeTruthy()
    expect(text()).toContain('Not known')
  })
})

it('offers no command where Gas City is not installed', async () => {
  await show({ running: null, installed: false }, { list_gas_cities: { ...list, gc: { found: false, path: null, version: null, note: null } } })
  expect(text()).toContain('Gas City was not found on this computer')
  for (const name of ['Start…', 'Install…', 'Create a city…']) expect(findButton(name), name).toBeUndefined()
})

describe('the cities of the computer', () => {
  it('forgets one after a question', async () => {
    const calls = await show()
    await click(button('Forget… (demo-city)'))
    await settle()
    expect(asked(calls)).toMatchObject({ command: ['unregister'], args: [['/work/demo-city']] })
    expect(text()).toContain('The folder, its issues and its settings stay.')
  })

  it('puts one that is not on the list back, and names the shared service', async () => {
    const off: GasCityList = { ...list, cities: list.cities.map(city => ({ ...city, registered: false, state: 'stopped' as CityState })) }
    const calls = await show({}, { list_gas_cities: off })
    await click(button('Add to the list… (demo-city)'))
    await settle()
    expect(asked(calls)).toMatchObject({ command: ['register'], args: [['/work/demo-city']] })
    expect(text()).toContain('installs and starts the background service')
  })
})

describe('a new city', () => {
  it('is created with a template and a coding tool, and keeps the files of the folder', async () => {
    const calls = await show({}, { list_gas_cities: noCity })
    await click(button('Create a city…'))
    await click(button('Review…'))
    expect(text()).toContain('Enter a folder.')
    await typeText(field('Folder'), 'my-city')
    await click(button('Review…'))
    expect(text()).toContain('Enter the complete path')
    expect(calls('preview_cli_command')).toEqual([])
    await typeText(field('Folder'), '/work/new-city/')
    await pick(field<HTMLSelectElement>('Start with'), 'minimal')
    await pick(field<HTMLSelectElement>('Coding tool'), 'codex')
    await click(button('Review…'))
    await settle()
    expect(asked(calls)).toMatchObject({
      command: ['init'], args: [['/work/new-city/']],
      flags: { template: 'minimal', 'default-provider': 'codex', 'preserve-existing': 'true' },
    })
    expect(asked(calls).flags['no-start']).toBeFalsy()
    expect(text()).toContain('can cost money')
    await click(button('Run command'))
    await settle()
    expect(calls('run_cli_command')).toHaveLength(1)
  })

  it('needs no coding tool when it is empty, and can stay off', async () => {
    const calls = await show({}, { list_gas_cities: noCity })
    await click(button('Create a city…'))
    await typeText(field('Folder'), '/work/new-city')
    await pick(field<HTMLSelectElement>('Start with'), 'empty')
    expect(text()).not.toContain('Check the sign-in first')
    await click(field('Start the city now'))
    await click(button('Review…'))
    await settle()
    expect(asked(calls).flags).toMatchObject({ template: 'empty', 'no-start': 'true' })
    expect(asked(calls).flags['default-provider']).toBeFalsy()
    expect(text()).toContain('is not on the list yet')
  })

  it('keeps what was entered when the review is closed', async () => {
    await show({}, { list_gas_cities: noCity })
    await click(button('Add an existing city…'))
    await typeText(field('Folder'), '/work/old-city')
    await click(button('Review…'))
    await settle()
    await click(button('Cancel'))
    expect(field('Folder').value).toBe('/work/old-city')
  })
})

describe('accounts and usage reports', () => {
  const service = 'https://gascity.com'

  it('asks a hosted service only after a click, and signs in in the terminal', async () => {
    const calls = await show({ accounts: [{ service, signed_in_at: '2026-12-24T10:00:00Z', is_default: true }] })
    expect(text()).toContain('Used when no service is named.')
    expect(calls('preview_cli_command')).toEqual([])
    await click(button(`Sign out… (${service})`))
    await settle()
    expect(asked(calls)).toMatchObject({ command: ['logout'], flags: { at: service } })
    expect(calls('run_cli_command')).toEqual([])
  })

  it('offers a sign-in without an account', async () => {
    await show()
    expect(text()).toContain('You are not signed in to any service.')
    await click(button('Sign in…'))
    expect(text()).toContain('BeadSpec+ does not see your password')
  })

  it.each([
    ['enabled', 'Gas City reports which commands are used.', 'Turn off…', 'Turn on…'],
    ['disabled', 'Nothing is reported.', 'Turn on…', 'Turn off…'],
  ])('says whether usage is reported: %s', async (state, sentence, offered, missing) => {
    await show({ metrics: { state, reason: null, receiver: 'usage.example' } })
    expect(text()).toContain(sentence)
    expect(findButton(offered)).toBeTruthy()
    expect(findButton(missing)).toBeUndefined()
  })
})
