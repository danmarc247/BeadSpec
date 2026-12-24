// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CliCommand } from '../../bindings'
import { useCliRuns } from '../../stores/cliRuns'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type } from '../../test/renderApp'
import { CommandCatalogue } from './CommandCatalogue'

const command = (path: string, rest: Partial<CliCommand>): CliCommand => ({
  path: path.split(' '), group: 'Rigs', title: path, description: `About ${path}`, usage: `gc ${path}`, examples: [], risk: 'read', mode: 'run', why: '', scope: 'project',
  json: false, passthrough: false, files_only: false, view: null, note: null, secret_flags: [], needs: [], args: [], flags: [], ...rest,
})
const COMMANDS = [
  command('rig list', { title: 'List rigs', view: 'rigs' }),
  command('rig remove', {
    title: 'Remove a rig', risk: 'change', args: [{ name: 'name', required: true, many: false }],
    flags: [{ name: 'force', short: null, kind: 'switch', many: false, value_name: null, default: null, help: 'Also with open work', risk: 'destructive', mode: null, choices: [] }],
  }),
  command('login', { title: 'Sign in', group: 'Account', mode: 'terminal', why: 'It opens a browser.' }),
  command('hook run', { title: 'Run a hook', group: 'Agent internals', mode: 'agent', why: 'Only hooks call it.' }),
]
const preview = { command: 'gc rig list', folder: '/city', host: null, risk: 'read', mode: 'run', asks: false, notes: [], token: 't1' }
const search = (text: string) => type(document.querySelector<HTMLInputElement>('input[type=search]')!, text)
const shown = () => document.body.textContent ?? ''

function setup(handlers: Parameters<typeof mockCommands>[0] = {}) {
  return mockCommands({
    list_cli_commands: () => ({ program: 'gc', version: '1.5.3', commands: COMMANDS }),
    list_pack_commands: () => [command('dolt sync', { title: 'Push databases', group: 'Pack “dolt”', risk: 'destructive', passthrough: true, args: [{ name: 'arguments', required: false, many: true }] })],
    read_cli_help: () => ({ version: '1.5.3', help: '' }),
    preview_cli_command: () => preview,
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: '{"rigs":[]}', truncated: false }),
    ...handlers,
  })
}
const open = async (props = {}) => {
  await renderApp(<CommandCatalogue program="gc" place={{ projectPath: '/p', cityPath: '/city' }} {...props} />)
  await settle()
}

beforeEach(() => useCliRuns.setState({ runs: [] }))
afterEach(cleanupApps)

describe('the list of commands', () => {
  it('finds a command by its title, name and flags, and hides those of agents at first', async () => {
    setup()
    await open()
    expect(shown()).toContain('4 commands')
    expect(findButton(/Run a hook/)).toBeUndefined()
    await click(button('Show commands for agents'))
    expect(findButton(/Run a hook/)).toBeTruthy()
    await search('open work')
    expect(findButton(/Remove a rig/)).toBeTruthy()
    expect(findButton(/List rigs/)).toBeUndefined()
    await search('nothing like it')
    expect(shown()).toContain('No command matches')
  })

  it('lists what the packs of the city add', async () => {
    const calls = setup()
    await open()
    expect(calls.find(call => call.command === 'list_pack_commands')?.args).toEqual({ cityPath: '/city' })
    await click(button(/Push databases/))
    await type(document.querySelector<HTMLTextAreaElement>('textarea')!, '--db\nmain')
    await click(button('Review…'))
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({ request: { command: ['dolt', 'sync'], args: [['--db', 'main']] } })
  })

  it('still works when the packs cannot be read', async () => {
    setup({ list_pack_commands: () => { throw 'pack.toml is not valid' } })
    await open()
    expect(shown()).toContain('pack.toml is not valid')
    expect(findButton(/List rigs/)).toBeTruthy()
  })

  it('opens any command in a terminal when that is asked for', async () => {
    const calls = setup({ preview_cli_command: () => ({ ...preview, mode: 'terminal' }) })
    await open()
    await click(button(/List rigs/))
    await click(button('Open in terminal…'))
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({ request: { terminal: true } })
    expect(document.querySelector('[role=dialog]')!.textContent).toContain('Open terminal')
  })

  it('runs a command that only reads without a question', async () => {
    const calls = setup()
    const views: string[] = []
    await open({ onOpenView: (view: string) => views.push(view) })
    await click(button(/List rigs/))
    await click(button('Open Rigs'))
    expect(views).toEqual(['rigs'])
    await click(button('Run'))
    await settle()
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(calls.find(call => call.command === 'run_cli_command')?.args).toMatchObject({ token: 't1', request: { command: ['rig', 'list'], city_path: '/city' } })
    expect(shown()).toContain('"rigs": []')
    expect(shown()).toContain('Ended without an error')
  })

  it('asks before a change and names the higher risk of a flag', async () => {
    const calls = setup({ preview_cli_command: () => ({ ...preview, command: 'gc rig remove --force app', risk: 'destructive', asks: true, notes: ['This city does not run.'] }) })
    await open()
    await click(button(/Remove a rig/))
    await click(button('Review…'))
    expect(shown()).toContain('Enter or choose “Name” first.')
    expect(calls.some(call => call.command === 'preview_cli_command')).toBe(false)
    await type(document.querySelector<HTMLInputElement>('input[type=text]')!, 'app')
    await click(document.querySelector('input[type=checkbox]')!)
    await click(button('Review…'))
    const dialog = document.querySelector('[role=dialog]')!
    for (const text of ['gc rig remove --force app', 'Cannot be undone', '/city', 'This city does not run.']) expect(dialog.textContent).toContain(text)
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
    await click(button('Cancel'))
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
    await click(button('Review…'))
    await click(button('Run command'))
    await settle()
    expect(calls.find(call => call.command === 'run_cli_command')?.args).toMatchObject({ request: { args: [['app']], flags: [{ name: 'force', values: [] }] } })
  })

  it('opens a command in the terminal, and offers to copy it when there is none', async () => {
    setup({
      preview_cli_command: () => ({ ...preview, command: 'gc login', mode: 'terminal', risk: 'change', asks: true }),
      open_cli_in_terminal: () => { throw 'BeadSpec+ found no terminal.' },
    })
    await open()
    await click(button(/Sign in/))
    expect(shown()).toContain('It opens a browser.')
    expect(findButton('Run')).toBeUndefined()
    await click(button('Open in terminal…'))
    await click(button('Open terminal'))
    await settle()
    expect(shown()).toContain('BeadSpec+ found no terminal.')
    expect(button('Copy: gc login')).toBeTruthy()
  })

  it('stops a running command and keeps its result', async () => {
    let finish = (_: unknown) => {}
    const calls = setup({
      run_cli_command: () => new Promise(resolve => { finish = resolve }),
      cancel_cli_command: () => true,
    })
    await open()
    await click(button(/List rigs/))
    await click(button('Run'))
    await settle()
    await click(button('Stop'))
    expect(calls.find(call => call.command === 'cancel_cli_command')?.args).toEqual({ token: 't1' })
    finish({ end: 'stopped', exit_code: null, output: 'half', truncated: false })
    await settle()
    expect(shown()).toContain('Stopped')
    expect(shown()).toContain('half')
  })

  it('says when another version is installed', async () => {
    setup({ read_cli_help: () => ({ version: '1.6.0', help: '' }) })
    await open()
    await settle()
    expect(shown()).toContain('1.6.0 is installed')
  })
})
