// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { emit } from '@tauri-apps/api/event'
import type { FocusTarget } from '../bindings'
import { PROJECT, click, closeApp, find, renderApp, settle, text, type AppOptions } from '../test/app'

afterEach(closeApp)

const follow = (options: AppOptions = {}) => renderApp({ settings: { followMcp: true }, ...options })

const OTHER = '/projects/lighthouse'
const view = () => decodeURIComponent(window.location.hash)

async function ask(target: FocusTarget, project_path = PROJECT) {
  await emit('mcp_focus', { project_path, target })
  await settle()
}

const connectAny = {
  connect_project: ({ projectPath }: Record<string, unknown>) => {
    if (projectPath === '/projects/broken') throw 'no database'
    return { project_path: projectPath, project_id: 'p2', name: 'x', prefix: 'x', compatible: true, schema_message: '' }
  },
}

describe('Follow MCP context', () => {
  it('opens the issue, change or view an agent asks for and says so', async () => {
    const app = await follow({ hash: { view: 'activity' } })
    await ask({ kind: 'issue', id: 'harbor-9k2.2' })
    expect(app.activeTab()).toBe('harbor-9k2.2')
    expect(view()).toContain('"view":"all"')
    expect(text()).toContain('An agent opened harbor-9k2.2')

    await ask({ kind: 'change', name: 'add-berth-reservations' })
    expect(view()).toContain('"view":"changes"')
    expect(view()).toContain('"change":"add-berth-reservations"')

    await ask({ kind: 'view', view: 'ready' })
    expect(view()).toContain('"view":"ready"')
  })

  it('switches the project first', async () => {
    const app = await follow({ handlers: connectAny })
    await ask({ kind: 'issue', id: 'harbor-9k2.2' }, OTHER)
    expect(app.calls.filter(c => c.command === 'connect_project').map(c => c.args.projectPath)).toEqual([PROJECT, OTHER])
    expect(app.activeTab()).toBe('harbor-9k2.2')
  })

  it('handles requests in order, also while a project is still opening', async () => {
    const app = await follow({ handlers: connectAny })
    await Promise.all([
      emit('mcp_focus', { project_path: OTHER, target: { kind: 'issue', id: 'harbor-9k2.1' } }),
      emit('mcp_focus', { project_path: PROJECT, target: { kind: 'issue', id: 'harbor-9k2.2' } }),
    ])
    await settle(5)
    expect(app.calls.filter(c => c.command === 'connect_project').map(c => c.args.projectPath)).toEqual([PROJECT, OTHER, PROJECT])
    expect(app.activeTab()).toBe('harbor-9k2.2')
  })

  it('stays in the project while a description is unsaved, without a dialog', async () => {
    const app = await follow({ handlers: connectAny })
    const { draftKey, setDraft } = await import('../stores/fieldDrafts')
    setDraft(draftKey(PROJECT, 'harbor-9k2.2'), { text: 'draft', base: '', status: 'editing' })
    await ask({ kind: 'view', view: 'ready' }, OTHER)
    expect(app.calls.filter(c => c.command === 'connect_project')).toHaveLength(1)
    expect(text()).toContain('unsaved')
  })

  it('keeps the project and explains when the other one does not open', async () => {
    const app = await follow({ handlers: connectAny })
    await ask({ kind: 'issue', id: 'x-1' }, '/projects/broken')
    expect(text()).toContain('no database')
    expect(app.activeTab()).toBeNull()
    await ask({ kind: 'issue', id: 'harbor-9k2.2' })
    expect(app.activeTab()).toBe('harbor-9k2.2')
  })

  it('skips requests that a newer one replaced, so that an agent cannot keep the window busy', async () => {
    const app = await follow({ handlers: connectAny })
    await Promise.all(Array.from({ length: 30 }, (_, n) =>
      emit('mcp_focus', { project_path: n % 2 ? PROJECT : OTHER, target: { kind: 'issue', id: `harbor-9k2.${n}` } })))
    await settle(5)
    expect(app.calls.filter(c => c.command === 'connect_project').length).toBeLessThanOrEqual(3)
    expect(app.activeTab()).toBe('harbor-9k2.29')
  })

  it('ignores a request that arrives after the person switched it off', async () => {
    await renderApp({ hash: { view: 'activity' }, settings: { followMcp: false } })
    await ask({ kind: 'view', view: 'ready' })
    expect(view()).toContain('"view":"activity"')
    expect(text()).not.toContain('An agent')
  })

  it('is off until the person switches it on in the settings', async () => {
    const app = await renderApp()
    await click(find('button', 'Settings'))
    await click(find('button', 'Coding agents'))
    const toggle = find('[role=switch]', 'Follow MCP context')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    await click(toggle)
    expect(app.stored.settings).toMatchObject({ followMcp: true })
  })

  it('leaves a copy of the module switches for programs without a window', async () => {
    const app = await renderApp({ modules: { enableGasCity: false } })
    // Startup avoids redundant writes until a module switch is mutated.
    expect(app.stored.modules).toBeUndefined()
    await click(find('button', 'Settings'))
    await click(find('[role=switch]', 'OpenSpec'))
    expect(app.stored.modules).toEqual({ enableOpenSpec: false, enableGasCity: false, enableGitCodeViews: true })
  })
})
