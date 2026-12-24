// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { MemoryEntry, MemoryLine } from '../../bindings'
import { PROJECT, HARBOR, click, closeApp, find, renderApp, settle, text, type, type Handlers } from '../../test/app'

afterEach(closeApp)

const note = (key: string, more: Partial<MemoryEntry> = {}): MemoryEntry =>
  ({ key, namespace: 'default', updated_at: Date.UTC(2026, 2, 5, 9, 30), ...more })

/** A Ruflo with these notes per place. */
const ruflo = (notes: { project?: MemoryEntry[]; home?: MemoryEntry[] }, handlers: Handlers = {}): Handlers => ({
  ruflo_version_probe: () => 'ruflo v3.88.1',
  ruflo_memory_list: ({ place }) => notes[place as 'project' | 'home'] ?? [],
  ruflo_memory_first_lines: () => [],
  ruflo_memory_text: ({ key }) => `Text of ${String(key)}`,
  ...handlers,
})
const open = (handlers: Handlers, project = PROJECT, memoryNamespace?: string) => renderApp({
  hash: { view: 'memory', memoryNamespace },
  project,
  handlers: {
    connect_project: () => ({ project_path: project, project_id: 'p1', name: 'harbor', prefix: 'harbor', compatible: true, schema_message: '' }),
    ...handlers,
  },
})
const noteButtons = () => [...document.querySelectorAll<HTMLButtonElement>('ul[aria-label=Notes] button')]
const headings = () => [...document.querySelectorAll('ul[aria-label=Notes] h3')].map(heading => heading.textContent)
const argsOf = (app: Awaited<ReturnType<typeof open>>, command: string) =>
  app.calls.filter(call => call.command === command).map(call => call.args)

describe('Memory', () => {
  it('lists the notes of the open project with their date, and no made-up score or preview', async () => {
    const app = await open(ruflo({ project: [note('type:note,ts:1'), note('type:note|ts:2')] }))
    expect(argsOf(app, 'ruflo_memory_list')).toEqual([{ projectPath: PROJECT, place: 'project', limit: 1000 }])
    expect(noteButtons()).toHaveLength(2)
    expect(noteButtons()[0].textContent).toMatch(/^Note.*2026/)
    expect(text()).not.toMatch(/0\.00|no ts|type:note/)
  })

  it('adds the first line of each text after the list, and finds notes by it', async () => {
    let answer = (_lines: MemoryLine[]) => {}
    const app = await open(ruflo(
      { project: [note('type:decision,ts:1'), note('type:decision,ts:2'), note('type:trajectory')] },
      { ruflo_memory_first_lines: () => new Promise<MemoryLine[]>(resolve => { answer = resolve }) },
    ))
    expect(noteButtons()).toHaveLength(3)
    answer([
      { key: 'type:decision,ts:1', namespace: 'default', line: 'Keep berths for 30 minutes' },
      { key: 'type:decision,ts:2', namespace: 'other', line: 'From another namespace' },
      { key: 'type:trajectory', namespace: 'default', line: 'Traced the login loop' },
    ])
    await settle()
    expect(noteButtons().map(button => button.textContent)).toEqual([
      expect.stringMatching(/^DecisionKeep berths for 30 minutes/),
      expect.stringMatching(/^DecisionMar/),
      expect.stringMatching(/^Work logTraced the login loop/),
    ])
    expect(argsOf(app, 'ruflo_memory_first_lines')).toEqual([{ projectPath: PROJECT, place: 'project' }])
    await type(document.querySelector<HTMLInputElement>('[aria-label="Search notes"]')!, 'berths for')
    expect(noteButtons()).toHaveLength(1)
  })

  it('shows the list also when the first lines cannot be read', async () => {
    await open(ruflo({ project: [note('type:decision')] }, { ruflo_memory_first_lines: () => { throw 'timed out' } }))
    expect(noteButtons()[0].textContent).toMatch(/^Decision/)
    expect(document.querySelector('[role=alert]')).toBeNull()
  })

  it('puts the notes of an issue under its title', async () => {
    const [first, second] = HARBOR.tasks
    await open(ruflo({ project: [
      note(`branch:main|repo:harbor|issue:${first.id}|type:trajectory|outcome:done|ts:1`),
      note(`issue:${second.id},type:decision`),
      note(`issue:${first.id},type:decision`),
    ] }))
    expect(headings()).toEqual([first.title, second.title])
    expect(noteButtons()[0].textContent).toMatch(/^Work logdoneharbor \/ main/)
    await click(noteButtons()[0])
    await click(find('button', 'Open issue'))
    expect(JSON.parse(decodeURIComponent(window.location.hash.slice(1))).taskId).toBe(first.id)
  })

  it('names a plan in words, and other notes as such', async () => {
    await open(ruflo({ project: [note('openspec:add-berth-reservations,type:review'), note('auto-17')] }))
    expect(headings()).toEqual(['Add berth reservations', 'Other notes'])
  })

  it('searches titles and keys, and says when nothing matches', async () => {
    await open(ruflo({ project: [note(`issue:${HARBOR.tasks[0].id},type:decision`), note('type:note,topic:caching')] }))
    const search = document.querySelector<HTMLInputElement>('[aria-label="Search notes"]')!
    await type(search, HARBOR.tasks[0].title.slice(0, 12))
    expect(noteButtons()).toHaveLength(1)
    await type(search, 'topic:caching')
    expect(noteButtons()[0].textContent).toMatch(/^Note: topic caching/)
    await type(search, 'xyzzy')
    expect(text()).toContain('Nothing matches these filters')
  })

  it('shows only the notes of the issue that led here, until all are asked for', async () => {
    const { id, title } = HARBOR.tasks[0]
    await open(ruflo({ project: [note(`branch:main,issue:${id},type:decision`), note('type:note')] }), PROJECT, `issue:${id}`)
    expect(text()).toContain(`Only notes about ${title}`)
    expect(noteButtons()).toHaveLength(1)
    await click(find('button', 'Show all notes'))
    expect(noteButtons()).toHaveLength(2)
    await closeApp()

    await open(ruflo({ project: [note('type:note')] }), PROJECT, 'session:s1')
    expect(text()).toContain('Nothing noted about this yet')
  })

  it('loads the text when a note is opened, from the namespace of the note', async () => {
    const app = await open(ruflo({ project: [note('type:note,ts:1', { namespace: 'patterns' })] }))
    expect(argsOf(app, 'ruflo_memory_text')).toEqual([])
    await click(noteButtons()[0])
    expect(find('[role=dialog] pre', 'Text of type:note,ts:1')).toBeTruthy()
    const raw = document.querySelector<HTMLDetailsElement>('[role=dialog] details')!
    expect(raw.open).toBe(false)
    expect(raw.textContent).toContain('Key: type:note,ts:1\nNamespace: patterns')
    expect(argsOf(app, 'ruflo_memory_text')).toEqual([{ projectPath: PROJECT, place: 'project', key: 'type:note,ts:1', namespace: 'patterns' }])
  })

  it('says why a text or a list could not be loaded', async () => {
    await open(ruflo({ project: [note('type:note')] }, { ruflo_memory_text: () => { throw 'Ruflo failed: Key not found: type:note' } }))
    await click(noteButtons()[0])
    expect(find('[role=alert]', /Key not found/)).toBeTruthy()
    await closeApp()

    await open(ruflo({}, { ruflo_memory_list: () => { throw 'Ruflo failed: database is locked' } }))
    expect(find('[role=alert]', /database is locked/)).toBeTruthy()
  })

  it('shows and deletes notes that BeadSpec+ used to keep in the home folder', async () => {
    const old = note('branch:main|type:validate-history|ts:1')
    const app = await open(ruflo({ home: [old] }, { ruflo_memory_delete: () => new Promise(() => {}) }))
    expect(text()).toContain('No notes in this project')
    await click(find('button', 'Home folder'))
    expect(find('button', 'Home folder').getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[aria-label="Store memory entry"]')).toBeNull()
    await click(noteButtons()[0])
    await click(find('button', 'Delete entry'))
    expect(argsOf(app, 'ruflo_memory_delete')).toEqual([{ projectPath: PROJECT, place: 'home', key: old.key, namespace: 'default' }])
    // It leaves the list before Ruflo has answered.
    expect(text()).toContain('No notes in your home folder')
  })

  it('stores a note in the project with a key that Ruflo accepts', async () => {
    const app = await open(ruflo({ project: [note('branch:main|type:note')] }, { ruflo_memory_store: () => null }), PROJECT, 'branch:main')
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
    expect(noteButtons()).toHaveLength(1)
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
    await click(find('button', /^Decision/))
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
    await click(find('button', /ago\s*done$/))
    expect(find('button', /paused$/)).toBeTruthy()
    expect(text()).not.toContain('failed')
    expect(text()).toContain(`Text of issue:${issue.id},type:trajectory,outcome:done`)
  })
})
