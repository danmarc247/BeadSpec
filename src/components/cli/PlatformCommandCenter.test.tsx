// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { CliCommand, CliProgram } from '../../bindings'
import { cleanupApps, click, mockCommands, renderApp, settle } from '../../test/renderApp'
import { PlatformCommandCenter } from './PlatformCommandCenter'

afterEach(cleanupApps)

function fakeCommand(program: CliProgram, name: string): CliCommand {
  return {
    path: [name],
    group: 'Core',
    title: `${program} ${name}`,
    description: `Run ${program} ${name}`,
    usage: `${program} ${name}`,
    examples: [],
    risk: 'read',
    mode: 'run',
    why: '',
    scope: 'project',
    json: false,
    passthrough: false,
    files_only: false,
    view: null,
    note: null,
    secret_flags: [],
    needs: [],
    args: [],
    flags: [],
  }
}

describe('PlatformCommandCenter', () => {
  it('renders all 6 external platforms and switches CommandCatalogue cleanly', async () => {
    const requested: CliProgram[] = []
    mockCommands({
      list_cli_commands: (args) => {
        const program = (args as { program: CliProgram }).program
        requested.push(program)
        return {
          program,
          version: '1.0.0',
          commands: [fakeCommand(program, 'status')],
        }
      },
      list_pack_commands: () => [],
    })

    await renderApp(<PlatformCommandCenter />)
    await settle()

    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    expect(tabs.map(t => t.textContent?.trim())).toEqual([
      'Beads (bd)',
      'OpenSpec',
      'Gas City (gc)',
      'GitNexus',
      'Ruflo',
      'CASS (opt-in)',
    ])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(document.body.textContent).toContain('bd status')

    const gitnexusTab = tabs.find(t => t.textContent?.includes('GitNexus'))!
    await click(gitnexusTab)
    await settle()

    expect(gitnexusTab.getAttribute('aria-selected')).toBe('true')
    expect(requested).toContain('gitnexus')
    expect(document.body.textContent).toContain('gitnexus status')
    expect(document.body.textContent).toContain('Code graph indexing')
  })
})
