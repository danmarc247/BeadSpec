// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CliCatalogue, OpenSpecSetup } from '../../../bindings'
import catalogue from '../../../../src-tauri/src/cli/openspec.json'
import { useCliRuns } from '../../../stores/cliRuns'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type as typeText } from '../../../test/renderApp'
import { ProjectSetup, SetupForm } from '../ProjectSetup'

const project = '/projects/harbor'
const NEW: OpenSpecSetup = { has_folder: false, project: [], computer: [], changes: [], problem: null }
const OLD_FILE = '.claude/commands/openspec/apply.md'
const CLAUDE = { tool: 'claude', name: 'Claude Code', folder: '.claude/skills', version: null }

function setup(found: OpenSpecSetup | (() => OpenSpecSetup)) {
  return mockCommands({
    read_open_spec_setup: () => typeof found === 'function' ? found() : found,
    list_cli_commands: () => catalogue as CliCatalogue,
    preview_cli_command: () => ({ command: 'openspec init', folder: project, host: null, risk: 'destructive', mode: 'run', asks: true, notes: [], token: 't1' }),
    run_cli_command: () => ({ end: 'finished', exit_code: 0, output: 'Setup complete', truncated: false }),
  })
}

const text = () => document.body.textContent ?? ''
const choose = async (id: string, value: string) => {
  const select = document.getElementById(id) as HTMLSelectElement
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
const flagsOf = (calls: ReturnType<typeof mockCommands>) => {
  const asked = calls.filter(call => call.command === 'preview_cli_command')
  const { flags } = asked[asked.length - 1].args.request as { flags: { name: string; values: string[] }[] }
  return Object.fromEntries(flags.map(({ name, values }) => [name, values[0] ?? true]))
}

beforeEach(() => useCliRuns.setState({ runs: [] }))
afterEach(cleanupApps)

describe('setting up OpenSpec', () => {
  it('names the old files that are deleted, before and in the question, and passes on every choice', async () => {
    let done = 0
    const calls = setup({ ...NEW, changes: [{ path: OLD_FILE, action: 'delete' }, { path: 'AGENTS.md', action: 'update' }, { path: '.agents/skills/openspec/SKILL.md', action: 'add' }] })
    await renderApp(<SetupForm project={project} onDone={() => { done++ }} />)
    await settle()
    expect(text()).toContain(OLD_FILE)
    expect(text()).toContain('AGENTS.md')
    expect(text()).not.toContain('.agents/skills/openspec/SKILL.md')
    await choose('openspec-tools', 'claude')
    await choose('openspec-tools', 'github-copilot')
    await choose('openspec-profile', 'core')
    await typeText(document.getElementById('openspec-language') as HTMLInputElement, 'German')
    await click(button('Set up…'))
    await settle()
    expect(document.querySelector('[role=dialog]')?.textContent).toContain(OLD_FILE)
    expect(flagsOf(calls)).toEqual({ tools: 'claude,github-copilot', scope: 'project', 'no-animation': true, language: 'German', profile: 'core', 'no-copilot-cloud': true })
    expect(calls.some(call => call.command === 'run_cli_command')).toBe(false)
    await click(button('Run command'))
    await settle()
    expect(done).toBe(1)
  })

  it('creates only the folder without a coding agent', async () => {
    const calls = setup(NEW)
    await renderApp(<SetupForm project={project} />)
    await settle()
    expect(text()).toContain('Nothing is deleted.')
    await click(button('Set up…'))
    await settle()
    expect(flagsOf(calls)).toEqual({ tools: 'none', scope: 'project', 'no-animation': true })
  })

  it('explains what a setup for all projects changes, and refuses agents that have no place for it', async () => {
    const calls = setup({ ...NEW, has_folder: true, project: [CLAUDE], changes: [{ path: OLD_FILE, action: 'delete' }] })
    await renderApp(<SetupForm project={project} />)
    await settle()
    await choose('openspec-tools', 'claude')
    await click(document.querySelector<HTMLInputElement>('input[value=global]')!)
    expect(text()).toContain('~/.agents/skills')
    expect(text()).toContain('removes its own instructions from this project, for Claude Code')
    expect(text()).not.toContain(OLD_FILE)
    await choose('openspec-tools', 'eve')
    expect(text()).toContain('Eve can only be set up in this project.')
    expect(button('Set up…').hasAttribute('disabled')).toBe(true)
    await click(button('Remove Eve'))
    await click(button('Set up…'))
    await settle()
    expect(flagsOf(calls)).toMatchObject({ tools: 'claude', scope: 'global' })
  })

  it('warns when the old files are not known', async () => {
    setup({ ...NEW, problem: 'OpenSpec did not answer' })
    await renderApp(<SetupForm project={project} />)
    await settle()
    expect(text()).toContain('could not find out which files')
    expect(text()).toContain('OpenSpec did not answer')
  })
})

describe('the installed instructions', () => {
  it('lists agents with folder and version, and says when an update is waiting', async () => {
    setup({
      has_folder: true, project: [CLAUDE, { ...CLAUDE, tool: 'cursor', name: 'Cursor', folder: '.cursor/skills', version: '1.2.0' }],
      computer: [{ ...CLAUDE, tool: 'codex', name: 'Codex', version: '2.4.2', folder: '.agents/skills' }], changes: [{ path: 'a', action: 'update' }, { path: 'b', action: 'add' }], problem: null,
    })
    await renderApp(<ProjectSetup project={project} />)
    await settle()
    expect(document.querySelector('ul[aria-label="In this project"]')?.textContent).toMatch(/Claude Code\.claude\/skills.*Cursor\.cursor\/skillsVersion 1\.2\.0/)
    expect(document.querySelector('ul[aria-label="For all your projects"]')?.textContent).toContain('~/.agents/skillsVersion 2.4.2')
    expect(text()).toContain('An update would change 2 files.')
  })

  it('can look again after a failure', async () => {
    let fails = true
    setup(() => { if (fails) throw 'No connection'; return NEW })
    await renderApp(<ProjectSetup project={project} />)
    await settle()
    expect(text()).toContain('No connection')
    fails = false
    await click(button('Try again'))
    await settle()
    expect(text()).toContain('No coding agent has instructions of OpenSpec in this project.')
  })
})
