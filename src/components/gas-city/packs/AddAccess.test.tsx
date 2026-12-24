// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CitySummary, CliCommand, CliFlag } from '../../../bindings'
import { useCliRuns } from '../../../stores/cliRuns'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { AccessList } from './AccessList'
import { AddAccess } from './AddAccess'

const CITY: CitySummary = { name: 'port-city', path: '/city', registered: true, state: 'running', rigs: [] }
const flag = (name: string, kind: CliFlag['kind'] = 'text'): CliFlag => ({ name, short: null, kind, many: false, value_name: null, default: null, help: '', risk: null, mode: null, choices: [] })
const command = (name: string): CliCommand => ({
  path: ['import', 'credential', name], group: 'Packs', title: `${name} access`, description: '', usage: '', examples: [], risk: 'change', mode: 'run', why: '', scope: 'project',
  json: false, passthrough: false, files_only: false, view: null, note: null, secret_flags: [], needs: name === 'add' ? [['--helper', '--token-file', '--token-env', '--ssh-key-file']] : [], args: [{ name: 'match', required: true, many: false }],
  flags: [flag('token-file'), flag('token-env'), flag('ssh-key-file'), flag('helper'), flag('username'), flag('global', 'switch')],
})
const FILE = '/home/me/.gc/pack-tokens/1'

function setup() {
  const calls = mockCommands({
    list_cli_commands: () => ({ program: 'gc', version: '1.5.3', commands: [command('add'), command('remove')] }),
    preview_cli_command: () => ({ command: 'gc import credential', folder: '/city', host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't1' }),
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: '', truncated: false }),
    save_pack_token: () => FILE, discard_pack_token: () => null,
    list_pack_access: () => [
      { address: 'git.example.org', username: 'x-access-token', kind: 'token', value: FILE, everywhere: true, from_environment: false },
      { address: null, username: null, kind: 'variable', value: 'GH_TOKEN', everywhere: true, from_environment: true },
    ],
  })
  return (name: string) => calls.filter(call => call.command === name)
}

const dialog = () => document.querySelector('[role=dialog]')!
const field = (label: string) => [...dialog().querySelectorAll('label')].find(el => el.textContent === label)!.control as HTMLInputElement
const inDialog = (name: string) => [...dialog().querySelectorAll('button')].find(entry => entry.textContent === name)!
/** The button that goes on. */
const last = () => { const all = dialog().querySelectorAll('button'); return all[all.length - 1] }

beforeEach(() => useCliRuns.setState({ runs: [] }))
afterEach(cleanupApps)

describe('access to a private repository', () => {
  it('puts a token into a file, and never into the command', async () => {
    const calls = setup()
    let done = 0
    await renderApp(<AddAccess city={CITY} address="git.example.org" onClose={() => {}} onDone={() => { done++ }} />)
    expect(field('Token').type).toBe('password')
    await type(field('Token'), 'tok-123')
    await click(inDialog('Review…'))
    await settle()
    expect(calls('save_pack_token').map(call => call.args)).toEqual([{ token: 'tok-123' }])
    const request = calls('preview_cli_command')[0].args.request as { flags: unknown }
    expect(request.flags).toEqual([{ name: 'token-file', values: [FILE] }])
    expect(JSON.stringify(calls('preview_cli_command'))).not.toContain('tok-123')
    expect(document.body.innerHTML).not.toContain('tok-123')
    await click(last())
    await settle()
    await click(inDialog('Close'))
    expect(done).toBe(1)
    expect(calls('discard_pack_token')).toHaveLength(0)
  })

  it('deletes the file when the entry is not made', async () => {
    const calls = setup()
    await renderApp(<AddAccess city={CITY} address="git.example.org" onClose={() => {}} onDone={() => {}} />)
    await type(field('Token'), 'tok-123')
    await click(inDialog('Review…'))
    await settle()
    await click(inDialog('Cancel'))
    expect(calls('discard_pack_token').map(call => call.args)).toEqual([{ file: FILE }])
  })

  it('is listed without the token, and removed together with its file', async () => {
    const calls = setup()
    const { host } = await renderApp(<AccessList city={CITY} />)
    expect(calls('list_pack_access')).toHaveLength(0)
    const fold = host.querySelector('details')!
    const { act } = await import('react')
    await act(async () => { fold.open = true; fold.dispatchEvent(new Event('toggle')) })
    await settle()
    const entries = [...host.querySelectorAll('[aria-label="Access entries"] li')]
    expect(entries.map(entry => entry.querySelectorAll('button').length)).toEqual([1, 0])
    expect(entries[0].textContent).toContain('Token, saved by BeadSpec+. For all cities')
    await click(button('Remove access to git.example.org'))
    await settle()
    expect((calls('preview_cli_command')[0].args.request as { args: unknown; flags: unknown })).toMatchObject({ args: [['git.example.org']], flags: [{ name: 'global', values: [] }] })
    await click(last())
    await settle()
    expect(calls('discard_pack_token').map(call => call.args)).toEqual([{ file: FILE }])
  })
})
