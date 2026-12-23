// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { click, closeApp, find, renderApp, text, PROJECT } from '../../test/app'

afterEach(closeApp)

const meta = { project_path: PROJECT, project_id: 'p1', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }
const count = (words: string) => text().split(words).length - 1

describe('a project that does not open', () => {
  it('gets one page with the reason, the next step and the original message', async () => {
    await renderApp({ handlers: { connect_project: () => { throw 'server_not_running:3307' } } })
    expect(count('Could not open harbor')).toBe(1)
    expect(count('database is not running')).toBe(1)
    expect(text()).toContain('bd dolt start')
    expect(document.querySelector('details pre')!.textContent).toBe('server_not_running:3307')
    expect(document.querySelector('details')!.open).toBe(false)
    expect(text()).not.toMatch(/No project (is )?open/)
  })

  it('shows the project once a new try works', async () => {
    let tries = 0
    await renderApp({ handlers: { connect_project: () => { if (tries++ < 2) throw 'connection_failed:refused'; return meta } } })
    await click(find('button', 'Try again'))
    expect(text()).toContain('Tried again just now, with the same result.')
    await click(find('button', 'Try again'))
    expect(text()).not.toContain('Could not open')
    expect(find('button', 'Project: harbor')).toBeTruthy()
  })

  it('says what is wrong now when a new try fails in another way', async () => {
    const errors = ['connection_failed:refused', 'Invalid project path: gone']
    await renderApp({ handlers: { connect_project: () => { throw errors.shift() ?? 'unexpected' } } })
    await click(find('button', 'Try again'))
    expect(text()).toContain('The folder of this project was not found')
    expect(text()).not.toContain('same result')
  })

  it('leads to the project menu and to the tools', async () => {
    await renderApp({ handlers: { connect_project: () => { throw 'bd CLI not found — install Beads 1.3 or newer' } } })
    await click(find('button', 'Choose'))
    expect(text()).toContain('+ Add project')
    await click(find('button', 'Open tools'))
    expect(document.querySelector<HTMLElement>('[data-settings-section]')!.dataset.settingsSection).toBe('Tools & Updates')
  })
})
