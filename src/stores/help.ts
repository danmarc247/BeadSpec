import { create } from 'zustand'
import type { TopicId } from '../lib/help'
import type { ShortcutId } from '../lib/shortcuts'

export type HelpPage =
  | { kind: 'home' }
  | { kind: 'topic'; id: string }
  /** The glossary, at one word when `term` is given. */
  | { kind: 'words'; term?: string }
  | { kind: 'shortcuts'; shortcut?: ShortcutId }

interface Place { page: HelpPage; query: string }

interface HelpState extends Place {
  open: boolean
  back: Place[]
  /** Counts the moves of the reader, so that the sheet knows when to move the focus. */
  moves: number
}

const START: HelpState = { open: false, page: { kind: 'home' }, query: '', back: [], moves: 0 }

export const useHelpStore = create<HelpState>(() => START)

/** Where the keyboard goes when the help closes. */
let opener: Element | null = null

export const topicPage = (id: TopicId): HelpPage => ({ kind: 'topic', id })

/** Open the help at a page. When it is open already, the reader can go back. */
export function openHelp(page: HelpPage) {
  if (useHelpStore.getState().open) return goTo(page)
  opener = document.activeElement
  useHelpStore.setState(state => ({ open: true, page, query: '', back: [], moves: state.moves + 1 }))
}

export function goTo(page: HelpPage) {
  useHelpStore.setState(state => ({
    page, query: '', back: [...state.back, { page: state.page, query: state.query }], moves: state.moves + 1,
  }))
}

export function goBack() {
  useHelpStore.setState(({ back, moves }) => back.length === 0 ? {} : { ...back[back.length - 1], back: back.slice(0, -1), moves: moves + 1 })
}

export const setHelpQuery = (query: string) => useHelpStore.setState({ query })

export function closeHelp() {
  useHelpStore.setState({ open: false })
  const usable = opener instanceof HTMLElement && opener !== document.body && opener.isConnected
  const target = usable ? opener as HTMLElement : document.querySelector<HTMLElement>('[data-help-button]')
  opener = null
  target?.focus()
}

/** What Escape does inside the help: a search is cleared first, then the help closes. */
export function stepOutOfHelp(target: EventTarget | null) {
  if (target instanceof HTMLInputElement && useHelpStore.getState().query) setHelpQuery('')
  else closeHelp()
}
