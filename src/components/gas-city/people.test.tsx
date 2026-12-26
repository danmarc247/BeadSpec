// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CityProviders, CityReminders, ProviderCheck, SectionInfo, SessionLook, SessionRow } from '../../bindings'
import { useProjectStore } from '../../hooks/useProject'
import { button, cleanupApps, click, field, findButton, pick, type } from '../../test/renderApp'
import { chooseFrom, showCity } from '../../test/showCity'
import { useToastStore } from '../../stores/toasts'
import running from './fixtures/running.json'

const CITY = '/work/demo-city'
const text = () => document.body.textContent ?? ''
const info = running.list_city_agents.info as SectionInfo
const PROVIDERS = {
  info,
  providers: [
    {
      name: 'claude', display_name: 'Claude Code', builtin: true, in_city: true,
      options: [{ key: 'permission_mode', label: 'Permission Mode', value: 'auto-edit', choices: [{ value: 'auto-edit', label: 'Edit automatically' }, { value: 'unrestricted', label: 'Bypass permissions' }] }],
    },
    { name: 'codex', display_name: 'Codex', builtin: true, in_city: false, options: [] },
  ],
} satisfies CityProviders
const CHECKS: ProviderCheck[] = [
  { name: 'claude', display_name: 'Claude Code', state: 'needs_sign_in', detail: null, sign_in: 'claude auth login' },
  { name: 'codex', display_name: 'Codex', state: 'not_installed', detail: null, sign_in: 'codex login' },
]

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
})
afterEach(async () => {
  useToastStore.setState({ toasts: [] })
  await cleanupApps()
})

describe('providers', () => {
  const open = async (answers = {}) => {
    const calls = await showCity('health', {
      list_city_providers: PROVIDERS, check_city_providers: CHECKS, open_provider_sign_in: null, set_provider_defaults: null,
      read_city_report: { info, rows: [], truncated: false }, ...answers,
    })
    await click(button('Providers'))
    return calls
  }

  it('shows who is signed in, opens the sign-in and looks again', async () => {
    const calls = await open()
    expect(text()).toContain('Not signed in')
    await click(button('Sign in to Claude Code'))
    expect(calls('open_provider_sign_in')).toEqual([{ cityPath: CITY, provider: 'claude' }])
    expect(text()).toContain('is open in your terminal')
    await click(button('Check again'))
    expect(calls('check_city_providers').map(({ fresh }) => fresh)).toEqual([false, true])
  })

  it('names the command when no terminal can be opened', async () => {
    await open({ open_provider_sign_in: () => { throw 'No terminal program was found.' } })
    await click(button('Sign in to Claude Code'))
    expect(text()).toContain('No terminal program was found.')
    expect(text()).toContain('claude auth login')
  })

  it('saves only the changed defaults and warns about a mode that does not ask', async () => {
    const calls = await open()
    await click(button('Change defaults of Claude Code'))
    expect(button('Save defaults')).toHaveProperty('disabled', true)
    await pick(field<HTMLSelectElement>('Permission Mode'), 'unrestricted')
    expect(text()).toContain('without asking')
    await click(button('Save defaults'))
    expect(calls('set_provider_defaults')).toEqual([{ cityPath: CITY, provider: 'claude', values: { permission_mode: 'unrestricted' } }])
  })
})

describe('agents', () => {
  it('creates an agent with instructions that starts paused', async () => {
    const calls = await showCity('agents', { list_city_providers: PROVIDERS, create_city_agent: null })
    await click(button('Create an agent…'))
    expect(text()).toContain('can take waiting work as soon as it is added')
    await type(field('Name'), 'tester')
    await pick(field<HTMLSelectElement>('Provider'), 'codex')
    await type(field<HTMLTextAreaElement>('Instructions (optional)'), 'Test every change.')
    await click(document.querySelector<HTMLInputElement>('[role=dialog] input[type=checkbox]')!)
    expect(text()).not.toContain('can take waiting work as soon as it is added')
    await click(button('Create agent'))
    expect(calls('create_city_agent')).toEqual([{ cityPath: CITY, agent: { name: 'tester', provider: 'codex', prompt: 'Test every change.', paused: true } }])
  })

  it('shows reminders at their agent, and apart when the agent is not listed', async () => {
    const agent = running.list_city_agents.agents.find(row => !row.housekeeping)!.name
    const reminder = { session_id: null, created_at: null, deliver_after: null, expires_at: null, attempts: 0, problem: null }
    await showCity('agents', {
      list_city_reminders: {
        truncated: false,
        reminders: [
          { ...reminder, id: 'n1', state: 'waiting', agent, text: 'Read the mail' },
          { ...reminder, id: 'n2', state: 'failed', agent: 'gone', text: 'Stop', attempts: 3, problem: 'session not found' },
        ],
      } satisfies CityReminders,
    })
    expect(text()).toContain('1 reminder waits')
    expect(text()).toContain('Other reminders1 reminder was not delivered')
    expect(text()).toContain('session not found')
  })
})

describe('rigs', () => {
  it('copies a project from an address only after the cost was shown', async () => {
    const calls = await showCity('rigs', { clone_city_rig: false })
    await click(button('Add a project…'))
    await click(document.querySelector<HTMLInputElement>('[role=dialog] input[value=address]')!)
    await type(field('Git address'), ' https://example.org/web.git ')
    expect(button('Copy and add')).toHaveProperty('disabled', true)
    await type(field('Name'), 'web')
    expect(text()).toContain('can cost money')
    await click(button('Copy and add'))
    expect(calls('clone_city_rig')).toEqual([{ cityPath: CITY, rig: { address: 'https://example.org/web.git', name: 'web', prefix: '', branch: '' } }])
    expect(text()).toContain('still copying the project')
  })

  it('shows the command for a folder, and offers later changes for a rig alone', async () => {
    await showCity('rigs', { pick_folder: '/work/web' })
    await click(button('Add a project…'))
    await click(button('Choose…'))
    expect(field('Folder').value).toBe('/work/web')
    await click(field('Start pausedNo agent works on the project until you resume the rig.'))
    await click(button('Review…'))
    expect(text()).toContain('gc rig add /work/web --start-suspended')
    expect(findButton('Change prefix…')).toBeDefined()
  })
})

describe('a session', () => {
  const session = running.list_city_agents.agents.find(agent => agent.session)!.session as SessionRow
  const look: SessionLook = {
    session, model: null, effort: null, permission_mode: null, is_busy: false, screen: null, truncated: false, problems: [],
    turns: [{ role: 'assistant', text: 'Done', at: null }],
  }
  const open = async (answers = {}) => {
    const calls = await showCity('agents', { look_at_session: look, list_session_helpers: [], ...answers })
    await click([...document.querySelectorAll('button')].find(element => element.getAttribute('aria-label')?.startsWith('Look at the session'))!)
    return calls
  }

  it('stops the step of a busy agent, and leaves the session open', async () => {
    const calls = await open({ look_at_session: { ...look, is_busy: true } })
    await chooseFrom('More for this session', 'Stop what it does now')
    expect(calls('change_city')).toMatchObject([{ change: { kind: 'stop_turn' } }])
  })

  it('reads older messages when asked, and what the helpers said', async () => {
    const calls = await open({
      look_at_session: ({ pages }: Record<string, unknown>) => ({ ...look, truncated: pages === 1 }),
      list_session_helpers: ['agent-a1'], read_session_helper: [{ role: 'assistant', text: 'Found two templates', at: null }],
    })
    await click(button('Show older messages'))
    expect(calls('look_at_session').map(({ pages }) => pages)).toContain(2)
    expect(findButton('Show older messages')).toBeUndefined()
    const tab = [...document.querySelectorAll<HTMLElement>('[role=tab]')].find(element => element.textContent?.startsWith('Helpers'))!
    tab.focus()
    await click(tab)
    expect(text()).toContain('Found two templates')
  })
})

it('archives the selected mail with one command', async () => {
  await showCity('mail')
  await click(button('Select'))
  expect(button('Archive selected…')).toHaveProperty('disabled', true)
  await click(button('Select all'))
  expect(text()).toMatch(/\d+ messages? selected/)
  await click(button('Archive selected…'))
  expect(text()).toContain('cannot be brought back here')
  expect(text()).toContain('gc mail archive dc-')
})

it('asks for the events of all cities only when that is ticked', async () => {
  const calls = await showCity('activity')
  expect(calls('list_city_activity')[0]).toMatchObject({ allCities: false })
  await click(field('Show all cities on this computer'))
  expect(calls('list_city_activity').slice(-1)[0]).toMatchObject({ allCities: true })
})
