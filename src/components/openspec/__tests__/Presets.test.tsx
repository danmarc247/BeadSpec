// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { CliCommand, LinkedPresets } from '../../../bindings'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { Presets } from '../Presets'

const GIT = { source: 'git@git.example:harbor/presets.git', commit: '4f1c2a90be7d3358c0a1', presets: ['quality', 'security'] }
const FOLDER = { source: '../office-presets', commit: null, presets: ['office'] }

const UPDATE: CliCommand = {
  path: ['preset', 'update'], group: 'Presets', title: 'Update presets', description: 'Links the latest commit.', usage: 'openspec preset update', examples: [], risk: 'change', mode: 'run', why: '', scope: 'project',
  json: false, passthrough: false, view: null, note: null, files_only: false, secret_flags: [], needs: [], args: [{ name: 'repo', required: false, many: false }], flags: [],
}

async function open(presets: LinkedPresets) {
  const calls = mockCommands({
    list_presets: () => presets,
    list_cli_commands: () => ({ program: 'openspec', version: '2.4.2', commands: [UPDATE] }),
    preview_cli_command: () => ({ command: 'openspec preset update', folder: '/projects/harbor', host: null, risk: 'change', mode: 'run', asks: true, notes: [], token: 't' }),
  })
  const { host } = await renderApp(<Presets project="/projects/harbor" />)
  await settle()
  return { host, updated: () => calls.filter(call => call.command === 'preview_cli_command').map(call => (call.args.request as { args: string[][] }).args) }
}

afterEach(cleanupApps)

describe('Presets', () => {
  it('lists the linked presets and updates one repository or all', async () => {
    const { host, updated } = await open({ links: [GIT, FOLDER, { ...GIT, source: 'https://git.example/more.git' }], problem: null })
    const rows = [...host.querySelectorAll('ul[aria-label="Linked presets"] > li')].map(row => row.textContent)
    expect(rows[0]).toContain('quality, securityNew changes use quality')
    expect(rows[0]).toContain('at commit 4f1c2a90be')
    expect(rows[1]).toContain('Changes in the folder apply at once.')
    // A folder has no commit to update.
    expect([...host.querySelectorAll('button')].filter(item => item.textContent === 'Update…')).toHaveLength(2)
    await click(button('Update…'))
    await settle()
    await click(button('Cancel'))
    await click(button('Update all…'))
    await settle()
    expect(updated()).toEqual([[[GIT.source]], [[]]])
  })

  it('offers no Update all for a single repository', async () => {
    await open({ links: [GIT], problem: null })
    expect(findButton('Update all…')).toBeUndefined()
  })

  it('says why OpenSpec cannot use a link', async () => {
    const { host } = await open({ links: [], problem: { code: 'preset_missing', message: 'Preset office was not found', fix: 'Link it again.' } })
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Preset office was not found\nLink it again.')
    expect(host.textContent).toContain('This project links no presets.')
  })
})
