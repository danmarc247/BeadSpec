// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolsEnvironmentReport } from '../../bindings'
import { buildDemoToolsReport } from '../../demo/tools'
import { CODE_WORDS } from '../../lib/toolFacts/managerWords'
import { PROJECT, click, closeApp, find, press, renderApp, settle, text, type AppOptions } from '../../test/app'

afterEach(closeApp)

const FRESH = { 'last-active-project': undefined }
const HAS = { has_beads: true, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: ['beads'] }
const location = (address: string) => ({ address, name: address.split('/').pop()!, capabilities: HAS })
const without = (id: string): ToolsEnvironmentReport => {
  const report = buildDemoToolsReport(null, 'known')
  return { ...report, read_only: false, tools: report.tools.map(tool => tool.id === id ? { ...tool, installed: false, status: 'missing', installed_version: null, resolved_path: null } : tool) }
}
const handlers = {
  look_at_environment: () => ({ home: '/home/dev', projects: [location(PROJECT), location('/projects/tidepool')] }),
  list_ssh_hosts: () => [],
  list_wsl_distributions: () => ({ supported: false, distributions: [] }),
  list_gas_cities: () => ({ gc: { found: false, path: null, version: null, note: null }, supervisor: { running: false, version: null, dashboard_url: null }, cities: [], truncated: false, problems: [] }),
  inspect_tools: () => buildDemoToolsReport(null, 'known'),
  detect_project_capabilities: () => HAS,
}

const start = (options: AppOptions = {}) =>
  renderApp({ project: null, ...options, stored: { ...FRESH, ...options.stored }, handlers: { ...handlers, ...options.handlers } })
const setup = () => document.querySelector<HTMLElement>('[data-tour="setup"]')
const heading = () => setup()?.querySelector('h1')?.textContent
const next = (name: string | RegExp = 'Continue') => click(find('button', name, setup()!))
const pick = (value: string) => click(setup()!.querySelector<HTMLInputElement>(`input[value="${value}"]`)!)
const modules = () => JSON.parse(window.localStorage.getItem('beadspec:module-settings') ?? '{}') as Record<string, unknown>
const saved = () => (JSON.parse(window.localStorage.getItem('beadspec:onboarding') ?? '{}') as { state?: Record<string, unknown> }).state
const reopen = async () => {
  const { openSetup } = await import('../../stores/onboarding')
  await act(async () => openSetup())
  await settle()
}

describe('who sees the setup', () => {
  it('opens at the very first start, with the focus on its question', async () => {
    await start()
    expect(heading()).toBe('How will you use BeadSpec+?')
    expect(document.activeElement?.tagName).toBe('H1')
    expect(setup()!.querySelectorAll('input:checked')).toHaveLength(0)
    expect(find('[role=group]', 'Step 1 of 6')).toBeTruthy()
  })

  it.each<[string, AppOptions]>([
    ['a project was open last time', { stored: { 'last-active-project': PROJECT } }],
    ['the last project was closed', { stored: { 'last-active-project': null } }],
    ['a project was added', { stored: { 'saved-projects': [] } }],
    ['parts were chosen in Settings', { modules: { preset: 'pm' } }],
  ])('leaves people alone when %s', async (_, options) => {
    await start(options)
    expect(setup()).toBeNull()
  })

  it('leaves people alone when their settings cannot be read', async () => {
    await start({ handlers: { 'plugin:store|load': () => { throw 'broken file' } } })
    expect(setup()).toBeNull()
  })
})

describe('the way through the setup', () => {
  it('asks for a choice, and says why it does not go on', async () => {
    await start()
    await next()
    expect(heading()).toBe('How will you use BeadSpec+?')
    expect(find('[role=alert]', /Choose a role to continue/)).toBeTruthy()
  })

  it('takes a manager from the choice to Progress, without a word about code', async () => {
    const app = await start()
    await pick('manager')
    expect(modules()).toMatchObject({ role: 'manager', preset: 'pm', enableGitCodeViews: false })
    await next()
    expect(heading()).toBe('How the work moves')
    expect(setup()!.querySelectorAll('ol > li')).toHaveLength(6)
    expect(setup()!.textContent).not.toMatch(CODE_WORDS)
    await next()
    expect(heading()).toBe('Which project do you want to follow?')
    expect(text()).not.toMatch(/\bgit\b|gitnexus|branch/i)
    await pick(PROJECT)
    await next(/^Open harbor/)
    expect(app.calls.find(call => call.command === 'connect_project')?.args).toMatchObject({ projectPath: PROJECT })
    expect(heading()).toBe('This computer has what you need')
    expect(setup()!.textContent).not.toMatch(/\d\.\d|gitnexus|\bgit\b/i)
    await next()
    expect(heading()).toBe('What do you want to see?')
    expect(setup()!.textContent).not.toMatch(/\bgit\b|\bcode\b/i)
    await next()
    expect(heading()).toBe('Setup finished')
    expect(setup()!.textContent).toContain('harbor')
    await next('Open Progress')
    expect(setup()).toBeNull()
    expect(decodeURIComponent(window.location.hash)).toContain('"view":"progress"')
    expect(saved()).toMatchObject({ finished: true, step: null })
  })

  it('takes a developer to the work that is ready', async () => {
    await start()
    await pick('developer')
    await next()
    await next()
    expect(heading()).toBe('Open a project')
    await pick(PROJECT)
    await next(/^Open harbor/)
    expect(heading()).toBe('Tools for this project')
    expect(setup()!.textContent).toContain('GitNexus')
    await next()
    expect(find('[role=switch]', 'Git and code')).toBeTruthy()
    await next()
    await next('Show ready work')
    expect(decodeURIComponent(window.location.hash)).toContain('"view":"ready"')
  })

  it('can be walked through without a project, and then offers to add one', async () => {
    await start()
    await pick('developer')
    await next()
    await next()
    await next('Continue without a project')
    expect(heading()).toBe('Tools on this computer')
    await next()
    await next()
    await next('Add a project')
    expect(setup()).toBeNull()
    expect(find('[role=dialog]', /Add a project/)).toBeTruthy()
  })

  it('keeps every choice when going back', async () => {
    await start()
    await pick('manager')
    await next()
    await next('Back')
    expect(setup()!.querySelector<HTMLInputElement>('input:checked')?.value).toBe('manager')
  })

  it('switches parts on and off, and keeps the role', async () => {
    await start()
    await pick('manager')
    for (const name of ['Continue', 'Continue', 'Continue without a project', 'Continue']) await next(name)
    await click(find('[role=switch]', 'Agent teams'))
    expect(modules()).toMatchObject({ enableGasCity: false, role: 'manager' })
    expect(setup()!.textContent).toContain('Connect it later in Settings')
  })

  it('connects a tracker and coding agents from here, and comes back', async () => {
    await start()
    await pick('developer')
    await next()
    await next()
    await pick(PROJECT)
    await next(/^Open harbor/)
    await next()
    await click(find('button', 'Connect the issue tracker', setup()!))
    expect(find('[role=dialog]', /Choose a tracker/)).toBeTruthy()
    await click(find('button', 'Cancel'))
    expect(heading()).toBe('What do you want to use?')
    await click(find('button', 'Set up coding agents', setup()!))
    expect(find('[role=dialog]', /Coding agents/)).toBeTruthy()
    await click(find('button', 'Close settings'))
    expect(heading()).toBe('What do you want to use?')
    await click(find('button', 'Look at the agent environments', setup()!))
    expect(find('[role=dialog]', /These programs run your coding agents/)).toBeTruthy()
    await click(find('button', 'Close settings'))
    expect(heading()).toBe('What do you want to use?')
  })
})

describe('leaving and coming back', () => {
  it('can be skipped, keeps the defaults, and goes on at the same step later', async () => {
    await start()
    await pick('manager')
    await next()
    await next()
    await next('Skip setup')
    expect(setup()).toBeNull()
    expect(saved()).toMatchObject({ skipped: true, step: 'project' })
    await click(find('button', 'Settings'))
    await click(find('button', 'Finish the setup'))
    expect(heading()).toBe('Which project do you want to follow?')
  })

  it('goes on after a restart in the middle', async () => {
    await start()
    await pick('developer')
    await next()
    await next()
    const state = window.localStorage.getItem('beadspec:onboarding')!
    await closeApp()
    await renderApp({ project: null, handlers, local: { 'beadspec:onboarding': state, 'beadspec:module-settings': '{"preset":"developer"}' } })
    expect(heading()).toBe('Open a project')
  })

  it('does not close on Escape the first time, but does when it was run before', async () => {
    await start()
    await press({ key: 'Escape' })
    expect(setup()).not.toBeNull()
    await next('Skip setup')
    await reopen()
    await press({ key: 'Escape' })
    expect(setup()).toBeNull()
  })

  it('starts from the beginning when it was finished', async () => {
    await renderApp({ handlers, local: { 'beadspec:onboarding': '{"state":{"started":true,"finished":true,"skipped":false,"step":null,"role":"developer"},"version":1}' } })
    expect(setup()).toBeNull()
    await reopen()
    expect(heading()).toBe('How will you use BeadSpec+?')
    expect(find('button', 'Close', setup()!)).toBeTruthy()
  })
})

describe('tools', () => {
  const toTools = async (role: string, report: ToolsEnvironmentReport) => {
    const app = await start({ handlers: { inspect_tools: () => report } })
    await pick(role)
    await next()
    await next()
    await next('Continue without a project')
    return app
  }

  it('says what is needed, shows the exact command first and installs nothing by itself', async () => {
    const app = await toTools('developer', without('bd'))
    expect(setup()!.textContent).toMatch(/Beads.*Needed/)
    await click(find('button', 'Add Beads'))
    expect(setup()!.textContent).toContain('brew install beads')
    expect(app.calls.filter(call => call.command === 'run_tool_action')).toEqual([])
  })

  it('tells a manager plainly that one thing is missing', async () => {
    await toTools('manager', without('bd'))
    expect(heading()).toBe('Beads is not installed')
    await next()
    expect(heading()).toBe('What do you want to see?')
  })

  it('goes on when the tools cannot be checked', async () => {
    const app = await start({ handlers: { inspect_tools: () => { throw 'no shell' } } })
    await pick('developer')
    await next()
    await next()
    await next('Continue without a project')
    expect(find('[role=alert]', /Could not look for the tools/)).toBeTruthy()
    await next()
    expect(heading()).toBe('What do you want to use?')
    expect(app.calls.some(call => call.command === 'run_tool_action')).toBe(false)
  })

  it('says what each tool stores, and opens the details in the help next to the page', async () => {
    await toTools('developer', without('gitnexus'))
    expect(setup()!.textContent).toContain('Noncommercial use only')
    expect(setup()!.textContent).toContain('Tracks issues, also called beads.')
    expect(setup()!.textContent).toContain('A Dolt database (Dolt keeps versions of data, as Git does of files), normally in the project’s .beads folder.')
    const more = find('button', 'More about Beads', setup()!)
    more.focus()
    await click(more)
    const help = find('aside', 'Help', setup()!)
    expect(help.textContent).toContain('What is Beads?')
    expect(help.contains(document.activeElement)).toBe(true)
    await press({ key: 'Escape' }, document.activeElement!)
    expect(setup()).not.toBeNull()
    expect(setup()!.querySelector('aside')).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  it('takes the help away with the setup', async () => {
    await toTools('manager', without('bd'))
    expect(setup()!.textContent).not.toMatch(CODE_WORDS)
    await click(find('button', 'More about Plans', setup()!))
    await next('Skip setup')
    expect(document.querySelector('aside[aria-label=Help]')).toBeNull()
  })
})
