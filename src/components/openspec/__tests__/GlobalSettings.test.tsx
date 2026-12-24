// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { CliCatalogue } from '../../../bindings'
import catalogue from '../../../../src-tauri/src/cli/openspec.json'
import { useCliRuns } from '../../../stores/cliRuns'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { GlobalSettings } from '../GlobalSettings'

const project = '/projects/harbor'
const text = () => document.body.textContent ?? ''
const ticked = () => [...document.querySelectorAll<HTMLInputElement>('fieldset input[type=checkbox]')].filter(box => box.checked).map(box => box.parentElement?.querySelector('span')?.firstChild?.textContent)
const box = (name: string) => [...document.querySelectorAll('fieldset label')].find(label => label.querySelector('span')?.firstChild?.textContent === name)?.querySelector('input') as HTMLInputElement

async function open(config: Record<string, unknown> | (() => Record<string, unknown>)) {
  const calls = mockCommands({
    inspect_open_spec: ({ report }) => JSON.stringify(report === 'store list' ? { stores: [{ id: 'plans', root: '/plans' }] } : typeof config === 'function' ? config() : config),
    list_cli_commands: () => catalogue as CliCatalogue,
    preview_cli_command: () => ({ command: 'openspec config', folder: project, host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't1' }),
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: 'Saved', truncated: false }),
  })
  await renderApp(<GlobalSettings project={project} />)
  await settle()
  const asked = () => {
    const previews = calls.filter(call => call.command === 'preview_cli_command')
    return previews[previews.length - 1]?.args.request as { command: string[]; args: string[][]; flags: { name: string }[] }
  }
  return { asked }
}

beforeEach(() => useCliRuns.setState({ runs: [] }))
afterEach(cleanupApps)

it('ticks the standard workflows and saves another selection in two steps', async () => {
  let config: Record<string, unknown> = { profile: 'core', delivery: 'skills', featureFlags: {} }
  const { asked } = await open(() => config)
  expect(ticked()).toEqual(['propose', 'explore', 'update', 'apply', 'sync', 'archive'])
  expect(button('Save the standard selection…').hasAttribute('disabled')).toBe(true)
  await click(box('verify'))
  await click(button('Save the selection…'))
  await settle()
  expect(asked()).toMatchObject({ command: ['config', 'set'], args: [['workflows'], ['["propose","explore","update","apply","verify","sync","archive"]']] })
  config = { ...config, workflows: ['propose', 'explore', 'apply', 'verify', 'update', 'sync', 'archive'] }
  await click(button('Run command'))
  await settle()
  // The result stays although the list below has changed.
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Saved')
  await click(button('Close'))
  expect(text()).toContain('Your selection is saved but not in use')
  await click(button('Use my selection…'))
  await settle()
  expect(asked().args).toEqual([['profile'], ['custom']])
})

it('ticks an own selection, keeps sync with archive, and can go back to the standard', async () => {
  const { asked } = await open({ profile: 'custom', workflows: ['propose', 'verify'] })
  expect(ticked()).toEqual(['propose', 'verify'])
  await click(box('archive'))
  expect(ticked()).toEqual(['propose', 'verify', 'sync', 'archive'])
  expect(box('sync').disabled).toBe(true)
  await click(button('Discard'))
  expect(ticked()).toEqual(['propose', 'verify'])
  for (const name of ['verify', 'explore', 'update', 'apply', 'archive']) await click(box(name))
  await click(button('Save the standard selection…'))
  await settle()
  expect(asked().args).toEqual([['profile'], ['core']])
})

it('shows every setting with its value and changes or resets it', async () => {
  const { asked } = await open({ profile: 'core', delivery: 'skills', skillsScope: 'global', defaultStore: 'docs', telemetry: { enabled: false }, featureFlags: { fast: true } })
  for (const value of ['All projects', 'Off', 'docs', 'Trial feature fast', 'Version 2 does not use it']) expect(text()).toContain(value)
  await click(button('Use the project…'))
  await settle()
  expect(asked().args).toEqual([['skillsScope'], ['project']])
  await click(button('Cancel'))
  await click(button('Turn on…'))
  await settle()
  expect(asked().args).toEqual([['telemetry.enabled'], ['true']])
  await click(button('Cancel'))
  const stores = document.querySelector<HTMLSelectElement>('select[aria-label=Store]')!
  await act(async () => {
    stores.value = 'plans'
    stores.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click(button('Use this store…'))
  await settle()
  expect(asked().args).toEqual([['defaultStore'], ['plans']])
  await click(button('Cancel'))
  await click(button('Use the default…'))
  await settle()
  expect(asked()).toMatchObject({ command: ['config', 'unset'], args: [['skillsScope']] })
  await click(button('Cancel'))
  await click(button('Reset all settings…'))
  await settle()
  expect(asked()).toMatchObject({ command: ['config', 'reset'], flags: [{ name: 'all' }, { name: 'yes' }] })
})

it('names the defaults, and offers a reset when the settings cannot be read', async () => {
  await open({ profile: 'core' })
  for (const value of ['The project (default)', 'On (default)', 'None (default)']) expect(text()).toContain(value)
  await cleanupApps()
  await open(() => { throw 'The settings file is damaged' })
  expect(text()).toContain('The settings file is damaged')
  expect(button('Reset all settings…')).toBeTruthy()
})
