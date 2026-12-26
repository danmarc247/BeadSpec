// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CliCommand, CliFlag } from '../../bindings'
import { useCliRuns } from '../../stores/cliRuns'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type } from '../../test/renderApp'
import { CommandAction, CommandDialog } from './CommandAction'

const flag = (name: string, rest: Partial<CliFlag> = {}): CliFlag => ({ name, short: null, kind: 'switch', many: false, value_name: null, default: null, help: `About ${name}`, risk: null, mode: null, choices: [], ...rest })
const REMOVE: CliCommand = {
  path: ['rig', 'remove'], group: 'Rigs', title: 'Remove a rig', description: 'Forgets a rig.', usage: 'gc rig remove', examples: [], risk: 'change', mode: 'run', why: '', scope: 'project',
  json: false, passthrough: false, files_only: false, view: null, note: null, secret_flags: [], needs: [], args: [{ name: 'name', required: true, many: false }], flags: [flag('force'), flag('dry-run'), flag('reason', { kind: 'text' })],
}
const LOGIN: CliCommand = { ...REMOVE, path: ['login'], title: 'Sign in', mode: 'terminal', why: 'It opens a browser.', args: [], flags: [] }
const preview = { command: 'gc rig remove app', folder: '/city', host: null, risk: 'change', mode: 'run', asks: true, notes: ['Work in it goes on.'], token: 't1' }
const dialog = () => document.querySelector('[role=dialog]')
const place = { projectPath: '/p', cityPath: '/city' }

function setup(handlers: Parameters<typeof mockCommands>[0] = {}) {
  return mockCommands({
    list_cli_commands: () => ({ program: 'gc', version: '1.5.3', commands: [REMOVE, LOGIN] }),
    preview_cli_command: () => preview,
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: 'Removed app', truncated: false }),
    ...handlers,
  })
}

beforeEach(() => useCliRuns.setState({ runs: [] }))
afterEach(cleanupApps)

describe('one command in its place', () => {
  it('is not offered where the city is View only, and says why', async () => {
    const calls = setup()
    const remote = { ...place, cityPath: 'ssh://box/city' }
    await renderApp(<>
      <CommandAction program="gc" command="rig remove" place={remote} preset={{ args: { name: 'app' } }}>Remove…</CommandAction>
      <CommandDialog program="gc" command="rig remove" place={remote} preset={{ args: { name: 'app' } }} fields={['reason']} onClose={() => {}} />
    </>)
    await settle()
    expect(button('Remove…')).toMatchObject({ disabled: true, title: expect.stringContaining('View only') })
    expect(dialog()!.textContent).toContain('set to View only')
    expect(button('Review…')).toHaveProperty('disabled', true)
    expect(calls.some(call => call.command === 'preview_cli_command')).toBe(false)
  })

  it('shows only the chosen fields, then the question, then the result', async () => {
    const calls = setup()
    let done = 0
    await renderApp(<CommandAction program="gc" command="rig remove" place={place} preset={{ args: { name: 'app' } }} fields={['reason']} onDone={() => { done++ }}>Remove…</CommandAction>)
    await click(button('Remove…'))
    await settle()
    expect(dialog()!.textContent).toContain('Forgets a rig.')
    expect(dialog()!.textContent).not.toContain('--force')
    await type(dialog()!.querySelector<HTMLTextAreaElement>('textarea, input[type=text]')!, 'old')
    await click(button('Review…'))
    await settle()
    for (const text of ['gc rig remove app', '/city', 'Work in it goes on.']) expect(dialog()!.textContent).toContain(text)
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
    await click(button('Run command'))
    await settle()
    expect(calls.find(call => call.command === 'run_cli_command')?.args).toMatchObject({ token: 't1', request: { args: [['app']], flags: [{ name: 'reason', values: ['old'] }] } })
    expect(dialog()!.textContent).toContain('Removed app')
    expect(done).toBe(1)
    await click(button('Close'))
    expect(dialog()).toBeNull()
  })

  it('goes straight to the question when there is nothing to enter', async () => {
    const calls = setup()
    await renderApp(<CommandAction program="gc" command="rig remove" place={place} preset={{ args: { name: 'app' }, flags: { force: 'true' } }}>Remove</CommandAction>)
    await click(button('Remove'))
    await settle()
    expect(calls.find(call => call.command === 'preview_cli_command')?.args).toMatchObject({ request: { flags: [{ name: 'force', values: [] }] } })
    expect(dialog()!.textContent).toContain('Run command')
  })

  it('shows a preview first and asks before the second step', async () => {
    const calls = setup({ preview_cli_command: ({ request }) => ({ ...preview, asks: JSON.stringify(request).includes('force') }) })
    const next = [{ label: 'Remove…', preset: { flags: { 'dry-run': '', force: 'true' } }, intro: <p>It is removed for good.</p> }]
    await renderApp(<CommandAction program="gc" command="rig remove" place={place} preset={{ args: { name: 'app' }, flags: { 'dry-run': 'true' } }} next={next}>Look…</CommandAction>)
    await click(button('Look…'))
    await settle()
    await settle()
    const runs = () => calls.filter(call => call.command === 'run_cli_command').map(call => (call.args.request as { flags: { name: string }[] }).flags.map(({ name }) => name))
    expect(runs()).toEqual([['dry-run']])
    await click(button('Remove…'))
    await settle()
    expect(dialog()!.textContent).toContain('It is removed for good.')
    expect(runs()).toHaveLength(1)
    await click(button('Run command'))
    await settle()
    expect(runs()).toEqual([['dry-run'], ['force']])
    expect(dialog()!.textContent).not.toContain('Remove…')
  })

  it('warns before retrying a timed-out write and refreshes the view', async () => {
    setup({ run_cli_command: () => ({ end: 'timed_out', exit_code: null, output: '', truncated: false }) })
    const { client } = await renderApp(<CommandAction program="gc" command="rig remove" place={place} preset={{ args: { name: 'app' } }}>Remove</CommandAction>)
    client.setQueryData(['rigs', '/city'], ['app'])
    await click(button('Remove'))
    await settle()
    await click(button('Run command'))
    await settle()
    expect(dialog()!.textContent).toContain('The result is unknown')
    expect(client.getQueryState(['rigs', '/city'])?.isInvalidated).toBe(true)
  })

  it('says why a command failed, and lets the reader go back', async () => {
    let done = 0
    setup({ run_cli_command: () => ({ end: 'finished', exit_code: 3, output: 'rig is busy', truncated: false }) })
    await renderApp(<CommandAction program="gc" command="rig remove" place={place} preset={{ args: { name: 'app' } }} fields={['reason']} onDone={() => { done++ }}>Remove…</CommandAction>)
    await click(button('Remove…'))
    await settle()
    await click(button('Review…'))
    await settle()
    await click(button('Run command'))
    await settle()
    expect(dialog()!.textContent).toContain('Ended with code 3')
    expect(dialog()!.textContent).toContain('rig is busy')
    expect(done).toBe(0)
    await click(button('Back'))
    expect(button('Review…')).toBeTruthy()
  })

  it('opens a terminal for a command that asks questions itself', async () => {
    const calls = setup({ preview_cli_command: () => ({ ...preview, command: 'gc login', mode: 'terminal' }), open_cli_in_terminal: () => null })
    await renderApp(<CommandAction program="gc" command="login" place={place}>Sign in…</CommandAction>)
    await click(button('Sign in…'))
    await settle()
    expect(dialog()!.textContent).toContain('It opens a browser.')
    await click(button('Open terminal'))
    await settle()
    expect(calls.some(call => call.command === 'open_cli_in_terminal')).toBe(true)
    expect(dialog()!.textContent).toContain('open in your terminal')
  })
})
