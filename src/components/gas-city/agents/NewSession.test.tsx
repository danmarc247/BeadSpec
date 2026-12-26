// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CityProviders, SessionRow } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, field, findButton, pick, type } from '../../../test/renderApp'
import { showCity } from '../../../test/showCity'
import { useToastStore } from '../../../stores/toasts'
import running from '../fixtures/running.json'

const CITY = '/work/demo-city'
const text = () => document.body.textContent ?? ''
const session = running.list_city_agents.agents.find(agent => agent.session)!.session as SessionRow
const PROVIDERS = {
  info: running.list_city_agents.info,
  providers: [{
    name: 'claude', display_name: 'Claude Code', builtin: true, in_city: true,
    options: [
      { key: 'permission_mode', label: 'Permission Mode', value: 'auto-edit', choices: [{ value: 'auto-edit', label: 'Edit automatically' }, { value: 'unrestricted', label: 'Bypass permissions' }] },
      { key: 'model', label: 'Model', value: '', choices: [{ value: '', label: 'Default' }, { value: 'opus', label: 'Opus' }] },
    ],
  }],
} as CityProviders
const select = (label: string, value: string) => pick(field<HTMLSelectElement>(label), value)

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
})
afterEach(async () => {
  useToastStore.setState({ toasts: [] })
  await cleanupApps()
})

describe('starting a session', () => {
  it('sends the kind and the name, says what it costs, and opens the session', async () => {
    const calls = await showCity('agents', { list_city_providers: PROVIDERS, start_city_session: session, look_at_session: () => { throw 'asleep' } })
    await click(button('Start a session…'))
    expect(button('Start session')).toHaveProperty('disabled', true)
    await select('Who works', 'provider claude')
    expect(text()).toContain('This uses your Claude Code account and can cost money.')
    await select('Permission Mode', 'unrestricted')
    expect(text()).toContain('runs commands without asking')
    await type(field('Title (optional)'), ' Login page ')
    await click(button('Start session'))
    expect(calls('start_city_session')).toEqual([{
      cityPath: CITY, session: { source: 'provider', name: 'claude', alias: '', title: 'Login page', message: '', options: { permission_mode: 'unrestricted' } },
    }])
    expect(calls('look_at_session')[0]).toEqual({ cityPath: CITY, sessionId: session.id, pages: 1 })
  })

  it('keeps what was entered when gc refuses it', async () => {
    await showCity('agents', { list_city_providers: PROVIDERS, start_city_session: () => { throw 'session alias already exists' } })
    await click(button('Start a session…'))
    await select('Who works', 'provider claude')
    await type(field('Short name'), 'sky')
    await click(button('Start session'))
    expect(document.querySelector('[role=alert]')?.textContent).toContain('session alias already exists')
    expect(field('Short name').value).toBe('sky')
  })

  it('says when the session is not ready yet', async () => {
    await showCity('agents', { list_city_providers: PROVIDERS, start_city_session: null })
    await click(button('Start a session…'))
    await select('Who works', 'provider claude')
    await click(button('Start session'))
    expect(text()).toContain('still starting the session')
    expect(findButton('Start session')).toBeUndefined()
  })
})
