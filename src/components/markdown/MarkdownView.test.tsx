// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SymbolHit, Task } from '../../bindings'
import { useWorkspaceStore } from '../../stores/workspace'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../test/renderApp'
import { MarkdownView } from './MarkdownView'

const HIT: SymbolHit = {
  symbol: { id: 'Function:src/ipc.ts:lookupSymbols', name: 'lookupSymbols', kind: 'Function', file: 'src/ipc.ts' },
  callers: 3,
  same_name_count: 1,
}

async function view(source: string, handlers: Parameters<typeof mockCommands>[0] = {}) {
  const calls = mockCommands({ lookup_symbols: () => { throw 'gitnexus not found' }, 'plugin:opener|open_url': () => null, ...handlers })
  const app = await renderApp(<MarkdownView source={source} project="/repo" />)
  await settle()
  return { ...app, calls }
}

afterEach(async () => {
  await cleanupApps()
  useWorkspaceStore.getState().resetAll()
})

describe('MarkdownView content', () => {
  it('shows tables as tables', async () => {
    const { host } = await view('| Field | Rule |\n|---|---|\n| berth_id | equality |\n| during | overlap |')
    expect([...host.querySelectorAll('th')].map(cell => cell.textContent)).toEqual(['Field', 'Rule'])
    expect([...host.querySelectorAll('td')].map(cell => cell.textContent)).toEqual(['berth_id', 'equality', 'during', 'overlap'])
  })

  it('shows checklists with the box and its text in one item', async () => {
    const { host } = await view('- [x] 1.1 Done step\n- [ ] 1.2 Next step')
    const items = [...host.querySelectorAll('li')]
    expect(items.map(item => item.textContent?.trim())).toEqual(['1.1 Done step', '1.2 Next step'])
    expect(items.map(item => item.querySelector('input')?.checked)).toEqual([true, false])
    expect(items.every(item => item.querySelector('input')?.disabled)).toBe(true)
    expect(items.map(item => item.querySelector('input')?.getAttribute('aria-label'))).toEqual(['Done', 'Not done'])
  })

  it('virtualizes very large checklists without breaking fenced code blocks', async () => {
    const checklist = Array.from({ length: 2000 }, (_, i) => `- [${i % 2 === 0 ? 'x' : ' '}] Step ${i + 1}`).join('\n')
    const source = `# Huge checklist\n\n\`\`\`md\n- [ ] Literal inside fence\n\`\`\`\n\n${checklist}`
    const { host } = await view(source)

    expect(host.querySelector('h1')?.textContent).toBe('Huge checklist')
    expect(host.querySelector('pre')?.textContent).toContain('- [ ] Literal inside fence')
    expect(host.textContent).toContain('2,000 checklist items')
    expect(host.textContent).toContain('1,000 done')
    // Only a small virtualized window is mounted in the DOM instead of all 2,000 rows.
    const renderedItems = host.querySelectorAll('li.task-list-item')
    expect(renderedItems.length).toBeGreaterThan(0)
    expect(renderedItems.length).toBeLessThan(120)
  })

  it('shows generics, placeholders, comments and code exactly as written', async () => {
    const { host } = await view('Run bd show <id> then Vec<String> works with `Option<Task>`.\n\n<!-- note -->\n\n```rust\nfn f() -> Result<Vec<Task>, String> {}\n```')
    expect(host.textContent).toContain('Run bd show <id> then Vec<String> works with Option<Task>.')
    expect(host.textContent).toContain('<!-- note -->')
    expect(host.querySelector('pre')?.textContent).toBe('fn f() -> Result<Vec<Task>, String> {}\n')
  })
})

describe('MarkdownView safety', () => {
  it.each([
    '<script>window.pwned = 1</script>',
    '<img src="x" onerror="window.pwned = 1">',
    '<svg><script>window.pwned = 1</script></svg>',
    '<style>body { display: none }</style>',
    '<div onmouseover="window.pwned = 1">hover</div>',
    '<iframe src="https://example.com"></iframe>',
  ])('shows %s as text', async payload => {
    const { host } = await view(payload)
    expect(host.textContent?.trim()).toBe(payload)
    expect(host.querySelector('script, img, svg, style, iframe, [onmouseover], [onerror]')).toBeNull()
  })

  it.each([
    '[x](javascript:alert(1))',
    '[x](data:text/html,<script>alert(1)</script>)',
    '[x](vbscript:msgbox)',
  ])('does not make %s a link', async source => {
    const { host } = await view(source)
    expect(host.querySelector('a[href]')).toBeNull()
  })

  it('opens web links outside the app window', async () => {
    const { host, calls } = await view('[docs](https://example.com/docs)')
    await click(host.querySelector('a')!)
    expect(calls.find(call => call.command === 'plugin:opener|open_url')?.args.url).toBe('https://example.com/docs')
  })

  it('does not load remote images, and offers to open them', async () => {
    const { host, calls } = await view('![Berth map](https://example.com/map.png)')
    expect(host.querySelector('img')).toBeNull()
    expect(host.textContent).toContain('Berth map')
    await click(button(/Berth map/))
    expect(calls.find(call => call.command === 'plugin:opener|open_url')?.args.url).toBe('https://example.com/map.png')
  })

  it('shows embedded raster images, which the content policy allows', async () => {
    const { host } = await view('![dot](data:image/png;base64,iVBORw0KGgo=)')
    expect(host.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=')
    expect(host.querySelector('img')?.alt).toBe('dot')
  })
})

describe('MarkdownView references', () => {
  const task = (id: string, title: string): Task => ({
    id, title, status: 'open', priority: 2, task_type: 'task', assignee: null, due_at: null, labels: [],
    worker_provenance: null, is_system: false, run_id: null, created_at: '', updated_at: '',
  })

  it('opens a referenced issue', async () => {
    const { host } = await view('Blocked by [harbor-4fd: Tide table import].')
    expect(host.textContent).toBe('Blocked by harbor-4fd Tide table import.')
    await click(button(/harbor-4fd/))
    const { root } = useWorkspaceStore.getState()
    expect(root.kind === 'leaf' && root.activeTabId).toBe('harbor-4fd')
  })

  it('links bare ids of known issues only', async () => {
    mockCommands({ lookup_symbols: () => [] })
    const app = await renderApp(null)
    app.client.setQueryData(['tasks', '/repo', {}], { tasks: [task('harbor-abc', 'Known')], total_count: 1 })
    await app.rerender(<MarkdownView source="See harbor-abc and harbor-4fd, not harbor-master or read-only." project="/repo" />)
    expect(findButton('harbor-abc')).toBeDefined()
    expect(findButton('harbor-4fd'), 'same prefix and a digit: a closed issue that is not in the list').toBeDefined()
    expect(findButton('harbor-master')).toBeUndefined()
    expect(findButton('read-only')).toBeUndefined()
    expect(app.host.textContent).toBe('See harbor-abc and harbor-4fd, not harbor-master or read-only.')
  })

  it('picks up issues from lists that are loaded later', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockCommands({ lookup_symbols: () => [] })
    const app = await renderApp(<MarkdownView source="See harbor-abc." project="/repo" />)
    expect(findButton('harbor-abc')).toBeUndefined()
    app.client.setQueryData(['tasks', '/repo', { status: 'open' }], { tasks: [task('harbor-xyz', 'Other')], total_count: 1 })
    await app.rerender(<MarkdownView source="See harbor-abc." project="/repo" className="a" />)
    app.client.setQueryData(['tasks', '/repo', { status: 'closed' }], { tasks: [task('harbor-abc', 'Known')], total_count: 1 })
    await app.rerender(<MarkdownView source="See harbor-abc." project="/repo" className="b" />)
    expect(findButton('harbor-abc')).toBeDefined()
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('marks symbols GitNexus knows and opens their summary', async () => {
    const { host, calls } = await view('Call lookupSymbols, not RandomNonExistentSymbol.', {
      lookup_symbols: ({ names }) => (names as string[]).map(name => name === HIT.symbol.name ? HIT : null),
    })
    expect(calls.filter(call => call.command === 'lookup_symbols').map(call => call.args.names)).toEqual([['lookupSymbols', 'RandomNonExistentSymbol']])
    expect([...host.querySelectorAll('.symbol-mention')].map(mention => mention.textContent)).toEqual(['lookupSymbols'])
    await click(host.querySelector('.symbol-mention')!)
    expect(document.body.textContent).toContain('3 callers')
  })

  it('shows plain text when GitNexus is not available', async () => {
    const { host } = await view('Call lookupSymbols.')
    expect(host.textContent).toBe('Call lookupSymbols.')
    expect(host.querySelector('.symbol-mention')).toBeNull()
  })
})
