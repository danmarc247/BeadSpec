// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChangedFile, CommitFiles, TraceSubject } from '../../../bindings'
import { PROJECT, button, cleanup, click, gitnexusStatus, queryButton, renderApp, settle } from '../../gitnexus/__tests__/harness'
import { CodeChanges } from '../CodeChanges'
import { useOpenDiffs } from '../openDiffs'
import { commit, commits, HASH, patch, problem, pull, pulls } from './fixtures'

const ISSUE: TraceSubject = { kind: 'issue', id: 'harbor-1.2' }

const file = (path: string, extra: Partial<ChangedFile> = {}): ChangedFile => ({
  path, old_path: null, status: 'modified', is_binary: false, additions: 1, deletions: 1, mode_change: null, ...extra,
})
const files = (list: ChangedFile[], extra: Partial<CommitFiles> = {}): CommitFiles => ({ files: list, total: list.length, incomplete: false, ...extra })

type Handlers = Parameters<typeof renderApp>[1]
const app = (handlers: Handlers, subject: TraceSubject = ISSUE) => renderApp(<CodeChanges project={PROJECT} subject={subject} />, {
  list_linked_commits: () => commits([commit()]),
  list_linked_pull_requests: () => pulls([pull()]),
  get_commit_files: () => files([file('src/a.ts'), file('src/b.ts')]),
  get_commit_file_patch: () => patch('-old\n+new'),
  get_gitnexus_status: () => gitnexusStatus({ state: 'not_indexed' }),
  ...handlers,
})
const openCommit = () => click(button('Reject overlapping reservations'))
const region = () => document.querySelector<HTMLElement>('[data-patch]')!
const press = async (key: string, target: Element = document.activeElement!) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  await act(async () => { target.dispatchEvent(event) })
  await settle()
  return event
}

beforeEach(() => {
  useOpenDiffs.setState({ open: {} })
  // jsdom does not scroll.
  HTMLElement.prototype.scrollIntoView = () => {}
})
afterEach(cleanup)

describe('diff of a commit', () => {
  it('reads the files and only the patch that is shown', async () => {
    const { host, argsOf } = await app({ get_commit_file_patch: ({ path }) => patch(`-old ${path}\n+new ${path}`) })
    expect(argsOf('get_commit_files')).toHaveLength(0)
    await openCommit()
    expect(argsOf('get_commit_file_patch')).toEqual([{ projectPath: PROJECT, commit: HASH, path: 'src/a.ts', oldPath: null }])
    expect(host.textContent).toContain('new src/a.ts')

    await click(button(/^b\.ts/))
    expect(argsOf('get_commit_file_patch')).toHaveLength(2)
    expect(host.textContent).toContain('new src/b.ts')
  })

  it('shows line numbers and says what was added and removed in words and signs', async () => {
    await app({ get_commit_file_patch: () => patch(' same\n-old\n+new') })
    await openCommit()
    const rows = [...region().querySelectorAll('tr[data-line]')].map(row => [...row.children].map(cell => cell.textContent))
    expect(rows).toEqual([
      ['1', '1', '', 'same'],
      ['2', '', '−Removed', 'old'],
      ['', '2', '+Added', 'new'],
    ])
  })

  it('makes characters visible that change how a line reads', async () => {
    await app({ get_commit_file_patch: () => patch('+safe\u202Eevil\r') })
    await openCommit()
    expect(region().textContent).toContain('safe⟨U+202E⟩evil␍')
  })

  it('makes them visible in names and titles too', async () => {
    const { host } = await app({
      list_linked_commits: () => commits([commit({ subject: 'Fix\u202Egnp', body: 'More\u200B' })]),
      get_commit_files: () => files([file('src/a\u202Egnp.ts', { status: 'renamed', old_path: 'b\u2066.ts' })]),
      get_commit_file_patch: () => patch('+a\u001b[2Kb\u00adc'),
    })
    expect(host.textContent).toContain('Fix⟨U+202E⟩gnp')
    await click(button(/^Fix/))
    expect(host.textContent).not.toMatch(/[\u202e\u2066\u200b\u001b\u00ad]/)
    expect(host.textContent).toContain('a⟨U+202E⟩gnp.ts')
    expect(region().textContent).toContain('a⟨U+001B⟩[2Kb⟨U+00AD⟩c')
  })

  it('does not call a change empty when its lines could not be found', async () => {
    const { host } = await app({ get_commit_file_patch: () => patch() })
    await openCommit()
    expect(host.textContent).not.toContain('The content did not change.')
    expect(host.textContent).toContain('The changed lines could not be read.')
  })

  it('says that a file at the end of a very large pull request was left out', async () => {
    const { host } = await app({
      get_pull_request_diff: () => ({ files: [file('src/a.ts')], patches: [{ ...patch(), total_lines: 40 }], incomplete: false }),
    })
    await click(button('No double bookings'))
    expect(host.textContent).toContain('First 0 of 40 lines shown.')
  })

  it('names the repository in the command for a pull request, which gh would guess wrong in a fork', async () => {
    const { host } = await app({
      get_pull_request_diff: () => ({ files: [file('src/a.ts')], patches: [{ ...patch('+a'), total_lines: 9 }], incomplete: false }),
    })
    await click(button('No double bookings'))
    expect(host.textContent).toContain('gh pr diff https://github.com/acme/harbor/pull/48')
  })

  it('explains renames, binary files, modes and empty changes', async () => {
    const { host, argsOf } = await app({
      get_commit_files: () => files([
        file('src/new.ts', { status: 'renamed', old_path: 'src/old.ts', additions: 0, deletions: 0 }),
        file('logo.png', { is_binary: true, status: 'added' }),
        file('run.sh', { mode_change: '100644 → 100755', additions: 0, deletions: 0 }),
      ]),
      get_commit_file_patch: () => patch(),
    })
    await openCommit()
    expect(host.textContent).toContain('Renamed from src/old.ts')
    expect(host.textContent).toContain('The content did not change.')
    expect(argsOf('get_commit_file_patch')[0].oldPath).toBe('src/old.ts')
    await click(button(/^logo\.png/))
    expect(host.textContent).toContain('This is a binary file')
    await click(button(/^run\.sh/))
    expect(host.textContent).toContain('100644 → 100755')
    // Binary files have no patch to read.
    expect(argsOf('get_commit_file_patch').map(args => args.path)).toEqual(['src/new.ts', 'run.sh'])
  })

  it('says what was cut and how to see the rest', async () => {
    const { host } = await app({
      get_commit_files: () => files([file("it's.json")], { total: 1234 }),
      get_commit_file_patch: () => {
        const cut = patch('+a\n+b')
        cut.hunks[0].lines[0].cut_chars = 5000
        return { ...cut, total_lines: 48120 }
      },
    })
    await openCommit()
    expect(host.textContent).toContain('1 of 1,234 files')
    expect(host.textContent).toContain('5,000 more characters')
    expect(host.textContent).toContain('First 2 of 48,120 lines shown.')
    expect(host.textContent).toContain(`git show ${HASH.slice(0, 7)} -- 'it'\\''s.json'`)
  })

  it('names a command that also works for a merge', async () => {
    const { host } = await app({
      list_linked_commits: () => commits([commit({ is_merge: true })]),
      get_commit_file_patch: () => ({ ...patch('+a'), total_lines: 9 }),
    })
    await openCommit()
    expect(host.textContent).toContain('git diff 4c1f0aa^1 4c1f0aa -- src/a.ts')
  })

  it('shows a problem with one file next to the file list', async () => {
    let broken = true
    const { host } = await app({
      get_commit_file_patch: () => {
        if (broken) throw problem('failed', 'git could not read the change.', 'fatal: bad object')
        return patch('+fixed')
      },
    })
    await openCommit()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('git could not read the change.')
    expect(button(/^b\.ts/)).toBeTruthy()
    broken = false
    await click(button('Try again'))
    expect(host.textContent).toContain('fixed')
  })
})

describe('diff of a pull request', () => {
  it('reads every patch at once', async () => {
    const { host, argsOf } = await app({
      get_pull_request_diff: () => ({ files: [file('src/a.ts'), file('src/b.ts')], patches: [patch('+first'), patch('+second')], incomplete: true }),
    })
    await click(button('No double bookings'))
    expect(host.textContent).toContain('first')
    await click(button(/^b\.ts/))
    expect(host.textContent).toContain('second')
    expect(host.textContent).toContain('Files at the end are missing')
    expect(argsOf('get_pull_request_diff')).toEqual([{ projectPath: PROJECT, number: 48 }])
    expect(argsOf('get_commit_file_patch')).toHaveLength(0)
  })
})

describe('keyboard', () => {
  it('opens on the diff, moves between changes, and goes back to the same row', async () => {
    await app({ get_commit_file_patch: () => patch('+one', '+two') })
    await openCommit()
    expect(document.activeElement).toBe(region())
    await press('n')
    expect(document.activeElement?.textContent).toBe('Line 1')
    await press('n')
    expect(document.activeElement?.textContent).toBe('Line 101')
    await press('p')
    expect(document.activeElement?.textContent).toBe('Line 1')
    expect((await press('Escape')).defaultPrevented).toBe(true)
    expect(region()).toBeNull()
    expect(document.activeElement).toBe(button('Reject overlapping reservations'))
  })

  it('keeps the arrow keys away from the issue list', async () => {
    const seen: string[] = []
    const listen = (event: KeyboardEvent) => { if (!event.defaultPrevented) seen.push(event.key) }
    document.addEventListener('keydown', listen)
    await app({})
    await openCommit()
    await press('ArrowDown')
    const nav = document.querySelector('nav')!
    expect(nav.querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    nav.querySelector<HTMLElement>('[tabindex="0"]')!.focus()
    await press('ArrowDown')
    document.removeEventListener('keydown', listen)
    expect(document.activeElement?.getAttribute('aria-current')).toBe('true')
    expect(document.activeElement?.textContent).toContain('b.ts')
    expect(seen).toEqual([])
  })
})

describe('GitNexus links', () => {
  const symbol = (name: string, path: string) => ({ symbol: { id: `id:${name}`, name, kind: 'Function', file: path }, callers: 1, same_name_count: 1 })
  const withIndex: Handlers = {
    get_gitnexus_status: () => gitnexusStatus(),
    get_commit_file_patch: () => patch('+export function createBerth() {\n+function helper() {'),
    lookup_symbols: ({ names }) => (names as string[]).map(name => symbol(name, name === 'createBerth' ? 'src/a.ts' : 'src/other.ts')),
  }
  const hash = () => decodeURIComponent(window.location.hash)

  it('offers only symbols the index has in this very file', async () => {
    await app(withIndex)
    await openCommit()
    expect(button('Code flows of createBerth')).toBeTruthy()
    expect(queryButton('Code flows of helper')).toBeUndefined()
    await click(button('Code flows of createBerth'))
    expect(hash()).toContain('"view":"processes"')
    expect(hash()).toContain('"symbolId":"id:createBerth"')
  })

  it('opens the impact of a symbol in the issue, also from an OpenSpec change', async () => {
    window.location.hash = encodeURIComponent('{"view":"changes"}')
    await app(withIndex, { kind: 'change', name: 'add-berths', slug: 'add-berths' })
    await openCommit()
    await click(button('Impact of createBerth'))
    expect(hash()).toContain('"impactSymbol":"createBerth"')
    expect(hash()).toContain('"view":"all"')
  })

  it('offers no impact when no issue is known', async () => {
    await app({
      ...withIndex,
      list_linked_commits: () => commits([commit({ reasons: [{ kind: 'change_files', folder: 'openspec/changes/add-berths' }] })]),
    }, { kind: 'change', name: 'add-berths', slug: 'add-berths' })
    await openCommit()
    expect(button('Code flows of createBerth')).toBeTruthy()
    expect(queryButton('Impact of createBerth')).toBeUndefined()
  })

  it('is hidden without a readable index', async () => {
    const { argsOf } = await app({ ...withIndex, get_gitnexus_status: () => gitnexusStatus({ state: 'not_installed' }) })
    await openCommit()
    expect(queryButton(/createBerth/)).toBeUndefined()
    expect(argsOf('lookup_symbols')).toHaveLength(0)
  })
})
