// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { LocationProblem, LocationProblemKind, ProjectCapabilities } from '../../bindings'
import { buildDemoToolsReport } from '../../demo/tools'
import { closeApp, click, find, press, renderApp, settle, text, type, type Handlers } from '../../test/app'
import type { ProjectSource } from '../../stores/addProject'
import { PROBLEMS } from './problems'

afterEach(closeApp)

const NOTHING: ProjectCapabilities = { has_beads: false, has_openspec: false, has_gas_city: false, has_gitnexus: false, has_git: false, detected_trackers: [] }
const BEADS = { ...NOTHING, has_beads: true, has_git: true }
const at = (address: string, capabilities = BEADS) => ({ address, name: address.split(/[\\/]/).pop()!, capabilities })
const meta = (path: unknown) => ({ project_path: String(path), project_id: 'p2', name: String(path).split(/[\\/]/).pop(), prefix: 'x', compatible: true, schema_message: '' })

const defaults: Handlers = {
  look_at_environment: () => ({ home: '/home/dev', projects: [] }),
  list_ssh_hosts: () => ['build-box'],
  list_wsl_distributions: () => ({ supported: true, distributions: [{ name: 'Ubuntu', running: true, is_default: true }, { name: 'Debian', running: false, is_default: false }] }),
  list_gas_cities: () => ({
    gc: { found: true, path: '/bin/gc', version: '1.5.3', note: null }, supervisor: { running: false, version: null, dashboard_url: null },
    cities: [{ name: 'port-city', path: '/projects/port-city', registered: true, state: 'supervisor_off', rigs: [{ name: 'quay', path: '/projects/quay', exists: true, has_beads: true }] }],
    truncated: false, problems: [],
  }),
  check_project_location: ({ address }) => at(String(address)),
  connect_project: ({ projectPath }) => meta(projectPath),
}

const dialog = () => document.querySelector<HTMLElement>('[data-tour="add-project"]')
const field = (label: string) => {
  const found = [...dialog()!.querySelectorAll('label')].find(element => element.textContent === label)
  return document.getElementById(found!.htmlFor) as HTMLInputElement
}
const button = (name: string | RegExp) => find('button', name, dialog()!)

async function open(handlers: Handlers = {}, source?: ProjectSource, address?: string) {
  const app = await renderApp({ handlers: { ...defaults, ...handlers } })
  if (source || address) {
    const { openAddProject } = await import('../../stores/addProject')
    await act(async () => openAddProject({ source, address }))
    await settle()
  } else {
    await click(find('button', /^Project: /))
    await click(find('button', '+ Add project…'))
  }
  const sent = (command: string) => app.calls.filter(call => call.command === command).map(call => call.args)
  const last = (command: string) => sent(command).slice(-1)[0]
  return { ...app, sent, last }
}

describe('a folder on this computer', () => {
  it('is checked before it is opened, then kept in the list', async () => {
    const { sent, last, stored } = await open()
    const connected = sent('connect_project').length
    await type(field('Folder'), '/projects/tidepool')
    await click(button('Check'))
    expect(sent('check_project_location')).toEqual([{ address: '/projects/tidepool' }])
    expect(sent('connect_project')).toHaveLength(connected)
    expect(dialog()!.textContent).toContain('Beads')
    await click(button('Open tidepool'))
    expect(last('connect_project')).toMatchObject({ projectPath: '/projects/tidepool' })
    expect(stored['saved-projects']).toMatchObject([{ project_path: '/projects/tidepool' }])
    expect(dialog()).toBeNull()
    await click(find('button', /^Project: tidepool/))
    expect(text()).toContain('+ Add project…')
  })

  it('comes from the folder picker, and nothing happens when that is closed', async () => {
    let answer: string | null = null
    const { sent } = await open({ pick_folder: () => answer })
    await click(button('Choose a folder…'))
    expect(sent('check_project_location')).toEqual([])
    answer = '/projects/tidepool'
    await click(button('Choose a folder…'))
    expect(field('Folder').value).toBe('/projects/tidepool')
    expect(button('Open tidepool')).toBeTruthy()
  })

  it('still takes a full SSH or WSL address', async () => {
    const { last } = await open()
    await type(field('Folder'), '  ssh://build-box:2222/srv/quay ')
    await press({ key: 'Enter' }, field('Folder'))
    await act(async () => { field('Folder').form!.requestSubmit() })
    await settle()
    expect(last('check_project_location')).toEqual({ address: 'ssh://build-box:2222/srv/quay' })
  })

  it('forgets the answer when the folder is changed', async () => {
    await open()
    await type(field('Folder'), '/projects/tidepool')
    await click(button('Check'))
    await type(field('Folder'), '/projects/other')
    expect(dialog()!.textContent).not.toContain('Open tidepool')
    expect(button('Check')).toBeTruthy()
  })

  it('ignores a slow answer for a folder that is not asked for any more', async () => {
    let reply: (value: unknown) => void = () => {}
    await open({ check_project_location: () => new Promise(resolve => { reply = resolve }) })
    await type(field('Folder'), '/projects/slow')
    await click(button('Check'))
    await type(field('Folder'), '/projects/other')
    await act(async () => reply(at('/projects/slow')))
    await settle()
    expect(dialog()!.textContent).not.toContain('Open slow')
  })

  it('stays open and explains it when the project does not open', async () => {
    const { stored } = await open({ connect_project: ({ projectPath }) => { if (projectPath === '/projects/tidepool') throw 'server_not_running:3307'; return meta(projectPath) } })
    await type(field('Folder'), '/projects/tidepool')
    await click(button('Check'))
    await click(button('Open tidepool'))
    expect(find('[role=alert]', /Could not open tidepool/).textContent).toContain('3307')
    expect(stored['saved-projects']).toBeUndefined()
  })
})

describe('another computer', () => {
  it('tests the connection and offers what it finds', async () => {
    const { last } = await open({ look_at_environment: ({ address }) => ({ home: '/home/dev', projects: address ? [at('ssh://build-box/home/dev/quay')] : [] }) }, 'ssh')
    await type(field('Host'), 'build-box')
    await click(button('Test connection'))
    expect(last('look_at_environment')).toEqual({ address: 'ssh://build-box/' })
    expect(dialog()!.textContent).toContain('Connected to build-box')
    await click(dialog()!.querySelector<HTMLInputElement>('input[value="ssh://build-box/home/dev/quay"]')!)
    expect(button('Open quay')).toBeTruthy()
  })

  it('finds the home folder there when the folder starts with ~', async () => {
    const { sent } = await open({}, 'ssh')
    await type(field('Host'), 'dev@build-box')
    await type(field('Folder'), '~/quay')
    await click(button('Check'))
    expect(sent('check_project_location')).toEqual([{ address: 'ssh://dev@build-box/home/dev/quay' }])
  })

  it.each(['-oProxyCommand=id', 'a b', 'host/../x', 'host;id', ''])('does not connect to %j', async host => {
    const { sent } = await open({}, 'ssh')
    const before = sent('look_at_environment').length
    await type(field('Host'), host)
    await click(button('Test connection'))
    expect(sent('look_at_environment')).toHaveLength(before)
    expect(find('[role=alert]', /host/i)).toBeTruthy()
  })

  it('never accepts an unknown host key: it shows the command for the terminal', async () => {
    const problem: LocationProblem = { kind: 'host_key_unknown', detail: 'Host key verification failed.', command: 'ssh build-box' }
    const { sent } = await open({ look_at_environment: ({ address }) => { if (address) throw problem; return { home: null, projects: [] } } }, 'ssh')
    await type(field('Host'), 'build-box')
    await click(button('Test connection'))
    const alert = find('[role=alert]', /is not confirmed yet/)
    expect(alert.textContent).toContain('ssh build-box')
    expect(alert.textContent).toContain('Host key verification failed.')
    expect(alert.textContent).not.toMatch(/accept anyway|trust/i)
    expect(button('Test again')).toBeTruthy()
    expect(dialog()!.querySelector('input[type=password]')).toBeNull()
    expect(sent('check_project_location')).toEqual([])
  })

  it('lists the rigs of a city there', async () => {
    const { sent } = await open({
      check_project_location: ({ address }) => at(String(address), { ...NOTHING, has_gas_city: true }),
      list_ssh_city_rigs: () => [meta('ssh://build-box/srv/city/quay')],
    }, 'ssh')
    await type(field('Host'), 'build-box')
    await type(field('Folder'), '/srv/city')
    await click(button('Check'))
    expect(sent('list_ssh_city_rigs')).toEqual([{ cityAddress: 'ssh://build-box/srv/city' }])
    expect(dialog()!.querySelector('input[value="ssh://build-box/srv/city/quay"]')).not.toBeNull()
  })
})

describe('WSL and Gas City', () => {
  it('starts with the default distribution', async () => {
    const { sent } = await open({}, 'wsl')
    expect(field('Distribution').value).toBe('Ubuntu')
    await type(field('Folder'), '/home/dev/quay')
    await click(button('Check'))
    expect(sent('check_project_location')).toEqual([{ address: 'wsl://Ubuntu/home/dev/quay' }])
  })

  it('is not offered where there is no WSL', async () => {
    await open({ list_wsl_distributions: () => ({ supported: false, distributions: [] }) })
    expect(dialog()!.querySelector('input[value="wsl"]')).toBeNull()
    expect(dialog()!.querySelector('input[value="ssh"]')).not.toBeNull()
  })

  it('offers the rigs of this computer', async () => {
    const { last } = await open({}, 'gascity')
    await click(dialog()!.querySelector<HTMLInputElement>('input[value="/projects/quay"]')!)
    await click(button('Open quay'))
    expect(last('connect_project')).toMatchObject({ projectPath: '/projects/quay' })
  })
})

describe('a folder without anything BeadSpec+ can show', () => {
  const plan = { address: '/projects/new', environment_label: 'This computer', beads_installed: true, command_preview: 'bd init --non-interactive --prefix new', prefix: 'new', starts_git: true }

  it('offers to set up Beads, and runs exactly the command that was shown', async () => {
    let ready = false
    const { sent } = await open({
      check_project_location: ({ address }) => at(String(address), ready ? BEADS : NOTHING),
      preview_beads_setup: () => plan,
      run_beads_setup: () => { ready = true; return { succeeded: true, message: 'The work list is ready.', output: '', truncated: false } },
    }, 'local', '/projects/new')
    expect(dialog()!.textContent).toContain('This folder has no work in it yet')
    expect(sent('preview_beads_setup')).toEqual([])
    await click(button('Set up Beads here'))
    expect(dialog()!.textContent).toContain(plan.command_preview)
    expect(sent('run_beads_setup')).toEqual([])
    await click(button('Run this command'))
    expect(sent('run_beads_setup')).toEqual([{ address: '/projects/new', confirmedCommand: plan.command_preview }])
    expect(button('Open new')).toBeTruthy()
  })

  it('offers to add Beads first when it is missing there', async () => {
    await open({
      check_project_location: ({ address }) => at(String(address), NOTHING),
      preview_beads_setup: () => ({ ...plan, beads_installed: false }),
      inspect_tools: () => {
        const report = buildDemoToolsReport(null, 'known')
        return { ...report, tools: report.tools.map(tool => tool.id === 'bd' ? { ...tool, installed: false, status: 'missing' } : tool) }
      },
    }, 'local', '/projects/new')
    await click(button('Set up Beads here'))
    expect(dialog()!.textContent).toContain('brew install beads')
    expect(dialog()!.textContent).not.toContain(plan.command_preview)
  })

  it('shows what went wrong when the command fails', async () => {
    await open({
      check_project_location: ({ address }) => at(String(address), NOTHING),
      preview_beads_setup: () => plan,
      run_beads_setup: () => ({ succeeded: false, message: 'The command failed with exit code 1.', output: 'read-only file system', truncated: false }),
    }, 'local', '/projects/new')
    await click(button('Set up Beads here'))
    await click(button('Run this command'))
    expect(find('[role=alert]', /exit code 1/).textContent).toContain('read-only file system')
  })
})

it('has plain words and a next step for every problem', () => {
  const kinds = Object.keys(PROBLEMS) as LocationProblemKind[]
  expect(kinds).toHaveLength(13)
  for (const kind of kinds) {
    const { title, text: next } = PROBLEMS[kind]
    expect(title, kind).not.toMatch(/error|failed|invalid|_/i)
    expect(next.length, kind).toBeGreaterThan(40)
  }
})
