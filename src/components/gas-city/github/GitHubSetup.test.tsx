// @vitest-environment jsdom
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { CityPack, GitHubSetup } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { CITY_PATH } from '../../../demo/gascity'
import { sampleGitHub } from '../../../demo/github'
import { createHandlers } from '../../../demo/handlers'
import { createDispatcher, type CommandHandlers } from '../../../demo/ipc'
import { parseOptions } from '../../../demo/options'
import { createPluginHandlers } from '../../../demo/plugins'
import { DemoProject } from '../../../demo/project'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, renderApp, settle, type, type IpcCall } from '../../../test/renderApp'
import { GasCityView } from '../GasCityView'

const panel = () => document.querySelector('[data-tour=github-setup]')
const dialog = () => document.querySelector('[data-tour=chat-action]')!
const inDialog = (name: string) => [...dialog().querySelectorAll('button')].find(other => other.textContent === name)!
const field = (label: string) => {
  const id = [...document.querySelectorAll('label')].find(el => el.textContent === label)?.htmlFor
  return document.getElementById(id ?? '') as HTMLInputElement
}
const ran = (calls: IpcCall[]) => calls.filter(({ command }) => command === 'run_chat_action').map(({ args }) => (args.action as { change: unknown }).change)

async function show(isUsed = true, setup?: Partial<GitHubSetup>): Promise<IpcCall[]> {
  const options = parseOptions(new URLSearchParams())
  const calls: IpcCall[] = []
  const handlers = createHandlers(options, new DemoProject(options))
  const changed: Partial<CommandHandlers> = setup ? { inspectCityGithub: () => ({ ...sampleGitHub(), ...setup }) } : {}
  if (isUsed) {
    changed.listCityPacks = async path => {
      const answer = await handlers.listCityPacks(path)
      const github: CityPack = { ...answer.packs[0], name: 'github', built_in: false, source: 'https://github.com/gastownhall/gascity-packs/tree/main/github' }
      return { ...answer, packs: [...answer.packs, github] }
    }
  }
  const dispatch = createDispatcher({ ...handlers, ...changed }, createPluginHandlers(options))
  mockIPC(async (command, payload) => {
    const args = (payload ?? {}) as Record<string, unknown>
    calls.push({ command, args })
    return structuredClone(await dispatch(command, args))
  }, { shouldMockEvents: true })
  window.location.hash = encodeURIComponent(JSON.stringify({ view: 'gascity', gasCityTab: 'packs', gasCityPack: 'github' }))
  await renderApp(<HashStateProvider><GasCityView /></HashStateProvider>)
  await settle()
  await settle()
  return calls
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver
  useProjectStore.setState({ activeProject: '/work/harbor', activeProjectId: 'harbor', connecting: null })
})

afterEach(async () => {
  await cleanupApps()
  clearMocks()
  localStorage.clear()
})

it('asks the pack only in a city that has it', async () => {
  const calls = await show(false)
  expect(document.querySelector('#pack-title')?.textContent).toBe('github')
  expect(panel()).toBeNull()
  expect(calls.filter(({ command }) => command === 'inspect_city_github')).toEqual([])
})

it('connects, changes and disconnects a repository after showing what changes', async () => {
  const calls = await show()
  expect(panel()!.textContent).toContain('GitHub cannot reach this city yet')
  await click(button('Connect…'))
  expect(panel()!.textContent).toContain('Enter one or more GitHub user names.')
  expect(calls.filter(({ command }) => command === 'preview_chat_action')).toEqual([])
  await type(field('Repository'), 'harbor-works/harbor')
  expect(field('Address in comments').value).toBe('@lead')
  await type(field('Who may give work'), '@rosa, ben')
  await click(button('Connect…'))
  expect(dialog().textContent).toContain('config/github-intake/rules.toml')
  expect(dialog().textContent).toContain(`gc --city ${CITY_PATH} service restart github-webhook`)
  expect(ran(calls)).toEqual([])
  await click(inDialog('Connect'))
  await click(inDialog('Close'))
  expect(ran(calls)).toEqual([{ kind: 'save', repository: 'harbor-works/harbor', users: ['rosa', 'ben'], installation: '', address: '@lead', agent: 'harbor/lead' }])
  const list = () => document.querySelector('[aria-label="Connected repositories"]')
  expect(list()?.textContent).toContain('@lead goes to harbor/lead')
  expect(list()?.textContent).toContain('Work from rosa, ben')

  await click(document.querySelector('[aria-label="Disconnect harbor-works/harbor"]')!)
  expect(dialog().textContent).toContain('The GitHub App stays installed')
  await click(inDialog('Disconnect'))
  await click(inDialog('Close'))
  expect(ran(calls)[1]).toEqual({ kind: 'forget', repository: 'harbor-works/harbor' })
  expect(list()).toBeNull()
})

it('names what is missing and offers no form for rules that it cannot read', async () => {
  await show(true, { running: false, missing: ['openssl'], problem: 'config/github-intake/rules.toml is not valid TOML.' })
  expect(panel()!.textContent).toContain('The pack needs openssl')
  expect(panel()!.textContent).toContain('The city is off')
  expect(panel()!.textContent).toContain('is not valid TOML')
  expect(field('Repository')).toBeNull()
  expect(button('Open the setup page').hasAttribute('disabled')).toBe(true)
})
