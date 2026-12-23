// @vitest-environment jsdom
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SymbolHit } from '../../bindings'
import { fixture } from '../gitnexus/__tests__/harness'
import { SymbolMentionMark, cachedSymbolHit, clearSymbolCache, extractCandidateSymbols } from './SymbolMentionMark'

const PROJECT = '/work/app'
const [hit] = fixture<(SymbolHit | null)[]>('symbol-hits')
const CONTENT = '<p>useAppState and missingName and useAppState</p>'

describe('extractCandidateSymbols', () => {
  it('extracts backticks, camel case, and snake case with stoplist filtering', () => {
    expect(extractCandidateSymbols('`lookup_symbols` DescriptionEditor useEffect do_thing ab_c')).toEqual([
      'lookup_symbols',
      'DescriptionEditor',
      'do_thing',
    ])
  })

  it('ignores plain words and all caps', () => {
    expect(extractCandidateSymbols('plain FOO bar')).toEqual([])
  })

  it('extracts lower camel case after markdown code marks are parsed', () => {
    expect(extractCandidateSymbols('runGitNexusStatus lookupSymbols parse_session_snapshots')).toEqual([
      'runGitNexusStatus',
      'lookupSymbols',
      'parse_session_snapshots',
    ])
  })
})

let editor: Editor | undefined

function open(lookupSymbols: (names: string[]) => Promise<(SymbolHit | null)[]>) {
  editor = new Editor({
    element: document.createElement('div'),
    extensions: [StarterKit, SymbolMentionMark.configure({ projectPath: PROJECT, lookupSymbols })],
    content: CONTENT,
  })
  return editor
}

const marked = () => [...editor!.view.dom.querySelectorAll('.symbol-mention')].map(element => element.textContent)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  editor?.destroy()
  clearSymbolCache(PROJECT)
  vi.useRealTimers()
})

describe('SymbolMentionMark', () => {
  it('looks all names up in one call and keeps the result for the hover card', async () => {
    const lookup = vi.fn(async () => [hit, null])
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)

    expect(lookup.mock.calls).toEqual([[['useAppState', 'missingName']]])
    expect(marked()).toEqual(['useAppState', 'useAppState'])
    expect(cachedSymbolHit(PROJECT, 'useAppState')).toEqual(hit)
  })

  it('asks again only after the index changed', async () => {
    const lookup = vi.fn(async () => [hit, null])
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)
    editor!.destroy()
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)
    expect(lookup).toHaveBeenCalledTimes(1)

    clearSymbolCache(PROJECT)
    editor!.destroy()
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)
    expect(lookup).toHaveBeenCalledTimes(2)
  })

  it('keeps every mark when a name is added while a lookup runs', async () => {
    const answers: (() => void)[] = []
    const lookup = vi.fn((names: string[]) => new Promise<(SymbolHit | null)[]>(resolve => {
      answers.push(() => resolve(names.map(() => hit)))
    }))
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)
    editor!.commands.insertContentAt(1, 'addedLater ')
    await vi.advanceTimersByTimeAsync(300)
    expect(lookup.mock.calls.map(([names]) => names)).toEqual([['useAppState', 'missingName'], ['addedLater']])

    answers[0]()
    await vi.advanceTimersByTimeAsync(0)
    answers[1]()
    await vi.advanceTimersByTimeAsync(0)
    expect(marked()).toEqual(['addedLater', 'useAppState', 'missingName', 'useAppState'])
  })

  it('leaves the text plain when the lookup fails, and does not remember the failure', async () => {
    const lookup = vi.fn(async (): Promise<(SymbolHit | null)[]> => { throw new Error('not indexed') })
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)
    expect(marked()).toEqual([])

    editor!.destroy()
    open(lookup)
    await vi.advanceTimersByTimeAsync(300)
    expect(lookup).toHaveBeenCalledTimes(2)
  })
})
