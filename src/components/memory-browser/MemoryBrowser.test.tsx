// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { MemoryEntry } from '../../bindings'
import { PROJECT, HARBOR, click, closeApp, find, renderApp, settle, text, type, type Handlers } from '../../test/app'

afterEach(closeApp)

const note = (key: string, more: Partial<MemoryEntry> = {}): MemoryEntry =>
  ({ key, namespace: 'default', updated_at: Date.UTC(2026, 11, 23, 9, 30), ...more })

/** A Ruflo with these notes per place. */
const ruflo = (notes: { project?: MemoryEntry[]; home?: MemoryEntry[] }, handlers: Handlers = {}): Handlers => ({
  ruflo_version_probe: () => 'ruflo v3.88.1',
  ruflo_memory_list: ({ place }) => notes[place as 'project' | 'home'] ?? [],
  ruflo_memory_text: ({ key }) => `Text of ${String(key)}`,
  ...handlers,
})
const open = (handlers: Handlers, project = PROJECT) => renderApp({
  hash: { view: 'memory' },
  project,
  handlers: {
    connect_project: () => ({ project_path: project, project_id: 'p1', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }),
    ...handlers,
  },
})
const argsOf = (app: Awaited<ReturnType<typeof open>>, command: string) =>
  app.calls.filter(call => call.command === command).map(call => call.args)

describe('Memory', () => {
  it('lists the notes of the open project with their date, and no made-up score or preview', async () => {
    const app = await open(ruflo({ project: [note('type:note,ts:1'), note('type:note|ts:2')] }))
    expect(argsOf(app, 'ruflo_memory_list')).toEqual([{ projectPath: PROJECT, place: 'project', limit: 1000 }])
    await click(find('button', /^type:note \(2\)/))
    expect(find('main button', /^type:note,ts:1/).textContent).toMatch(/2026/)
    expect(text()).not.toMatch(/0\.00|no ts/)
  })

  it('loads the text when a note is opened, from the namespace of the note', async () => {
    const app = await open(ruflo({ project: [note('type:note,ts:1', { namespace: 'patterns' })] }))
    await click(find('button', /^type:note \(1\)/))
    expect(argsOf(app, 'ruflo_memory_text')).toEqual([])
    await click(find('main button', /^type:note,ts:1/))
    expect(find('[role=dialog] pre', 'Text of type:note,ts:1')).toBeTruthy()
    expect(argsOf(app, 'ruflo_memory_text')).toEqual([{ projectPath: PROJECT, place: 'project', key: 'type:note,ts:1', namespace: 'patterns' }])
  })

  it('says why a text or a list could not be loaded', async () => {
    await open(ruflo({ project: [note('type:note')] }, { ruflo_memory_text: () => { throw 'Ruflo failed: Key not found: type:note' } }))
    await click(find('button', /^type:note \(1\)/))
    await click(find('main button', /^type:note/))
    expect(find('[role=alert]', /Key not found/)).toBeTruthy()
    await closeApp()

    await open(ruflo({}, { ruflo_memory_list: () => { throw 'Ruflo failed: database is locked' } }))
    expect(find('[role=alert]', /database is locked/)).toBeTruthy()
  })

  it('shows and deletes notes that BeadSpec used to keep in the home folder', async () => {
    const old = note('branch:main|type:validate-history|ts:1')
    const app = await open(ruflo({ home: [old] }, { ruflo_memory_delete: () => new Promise(() => {}) }))
    expect(text()).toContain('No notes in this project')
    await click(find('button', 'Home folder'))
    expect(find('button', 'Home folder').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[aria-label="Store memory entry"]')).toBeNull()
    await click(find('button', /^branch:main \(1\)/))
    await click(find('main button', /^branch:main\|/))
    await click(find('button', 'Delete entry'))
    expect(argsOf(app, 'ruflo_memory_delete')).toEqual([{ projectPath: PROJECT, place: 'home', key: old.key, namespace: 'default' }])
    // It leaves the list before Ruflo has answered.
    expect(find('button', 'All (0)')).toBeTruthy()
  })

  it('stores a note in the project with a key that Ruflo accepts', async () => {
    const app = await open(ruflo({ project: [note('branch:main|type:note')] }, { ruflo_memory_store: () => null }))
    await click(find('button', /^branch:main \(1\)/))
    await click(find('button', 'Store memory entry'))
    const key = document.querySelector<HTMLInputElement>('#memory-key')!
    expect(key.value).toBe('branch:main,')
    await type(key, 'branch:main,type:decision')
    await type(document.querySelector<HTMLTextAreaElement>('#memory-value')!, '- one')
    await click(find('button', 'Store'))
    expect(argsOf(app, 'ruflo_memory_store')).toEqual([{ projectPath: PROJECT, key: 'branch:main,type:decision', value: '- one' }])
    expect(document.querySelector('#memory-key')).toBeNull()
  })

  it('keeps the dialog open and says why a key was refused', async () => {
    await open(ruflo({}, { ruflo_memory_store: () => { throw 'Ruflo does not accept | in a key.' } }))
    await click(find('button', 'Store memory entry'))
    await type(document.querySelector<HTMLInputElement>('#memory-key')!, 'a|b')
    await type(document.querySelector<HTMLTextAreaElement>('#memory-value')!, 'text')
    await click(find('button', 'Store'))
    expect(find('[role=alert]', 'Not stored. Ruflo does not accept | in a key.')).toBeTruthy()
    expect(document.querySelector<HTMLTextAreaElement>('#memory-value')!.value).toBe('text')
  })

  it('does not ask for notes of an SSH project, and still offers the home folder', async () => {
    const project = 'ssh://dev-box/srv/harbor'
    const app = await open(ruflo({ home: [note('type:note')] }), project)
    expect(text()).toContain('Not available for SSH projects')
    expect(argsOf(app, 'ruflo_memory_list')).toEqual([])
    await click(find('button', 'Home folder'))
    expect(find('button', /^type:note \(1\)/)).toBeTruthy()
  })

  it('looks for the Ruflo inside WSL for a WSL project', async () => {
    const project = '\\\\wsl.localhost\\Ubuntu\\home\\dev\\harbor'
    const app = await open(ruflo({ project: [] }), project)
    expect(argsOf(app, 'ruflo_version_probe')).toEqual([{ projectPath: project }])
  })
})

describe('the notes of an issue', () => {
  const issue = HARBOR.tasks[0]
  const openIssue = async (handlers: Handlers) => {
    const app = await renderApp({ hash: { view: 'all', taskId: issue.id }, handlers })
    await click(document.querySelector(`[data-issue-row="${issue.id}"]`)!)
    await settle(20)
    await click(find('button', 'Related memories'))
    await settle(20)
    return app
  }

  it('searches the project, keeps notes from the default namespace and loads the text on opening', async () => {
    const app = await openIssue(ruflo({}, {
      ruflo_memory_search: () => [
        { key: 'branch:main,type:decision', namespace: 'default', preview: 'Used an...' },
        { key: 'auto-1', namespace: 'session', preview: 'Session' },
      ],
    }))
    expect(argsOf(app, 'ruflo_memory_search')[0].projectPath).toBe(PROJECT)
    expect(text()).toContain('Used an...')
    expect(text()).not.toContain('auto-1')
    await click(find('button', /^type:decision/))
    expect(text()).toContain('Text of branch:main,type:decision')
  })

  it('shows only the trajectories of this issue, with old and new keys', async () => {
    await openIssue(ruflo({
      project: [
        note(`issue:${issue.id},type:trajectory,outcome:done`),
        note(`issue:${issue.id}|type:trajectory|outcome:paused`),
        note('issue:other-1,type:trajectory,outcome:failed'),
        note(`issue:${issue.id},type:decision`),
      ],
    }, { ruflo_memory_search: () => [] }))
    await click(find('button', 'trajectory'))
    await click(find('button', /done$/))
    expect(find('button', /paused$/)).toBeTruthy()
    expect(text()).not.toContain('failed')
    expect(text()).toContain(`Text of issue:${issue.id},type:trajectory,outcome:done`)
  })
})
