import { useCallback, useEffect, useRef, type FocusEvent } from 'react'

/** Moves the keyboard to the part that a narrow window shows: into the tabs, and back to the row of the issue. */
export function useFocusShownPart(isNarrow: boolean, tabsAlone: boolean) {
  const listRef = useRef<HTMLDivElement>(null)
  const tabsRef = useRef<HTMLElement>(null)
  const lastInList = useRef<HTMLElement | null>(null)
  const shown = useRef(tabsAlone)

  const rememberFocus = useCallback((event: FocusEvent<HTMLElement>) => { lastInList.current = event.target }, [])

  useEffect(() => {
    if (shown.current === tabsAlone) return
    shown.current = tabsAlone
    const [from, to] = tabsAlone ? [listRef.current, tabsRef.current] : [tabsRef.current, listRef.current]
    if (!isNarrow || !to) return
    let stop = () => {}
    const restoreFocus = () => {
      const active = document.activeElement
      if (active && active !== document.body && !from?.contains(active)) return
      if (tabsAlone) stop = focusScroller(to)
      else rowOfOpenIssue(to, lastInList.current)?.focus({ preventScroll: true })
      if (!to.contains(document.activeElement)) focusOnce(to)
    }
    // Back must restore the row before the next key can move the highlight.
    if (!tabsAlone) {
      restoreFocus()
      return
    }
    // A dialog or menu that opened an issue needs a frame to give focus back.
    const frame = requestAnimationFrame(restoreFocus)
    return () => { cancelAnimationFrame(frame); stop() }
  }, [isNarrow, tabsAlone])

  return { listRef, tabsRef, rememberFocus }
}

/** Focuses a part that is no control. It does not stay focusable: a click inside would take the scroll keys away from its content. */
function focusOnce(part: HTMLElement) {
  part.tabIndex = -1
  part.addEventListener('blur', () => part.removeAttribute('tabindex'), { once: true })
  part.focus({ preventScroll: true })
}

/** Focuses the content that scrolls, so that Page Down works at once. It can still be loading. */
function focusScroller(tabs: HTMLElement): () => void {
  const focus = () => {
    const scroller = tabs.querySelector<HTMLElement>('[data-scroller], [role=tabpanel][data-state=active]')
    scroller?.focus({ preventScroll: true })
    return scroller !== null
  }
  if (focus()) return () => {}
  focusOnce(tabs)
  const observer = new MutationObserver(() => {
    if (document.activeElement !== tabs || focus()) observer.disconnect()
  })
  observer.observe(tabs, { childList: true, subtree: true })
  return () => observer.disconnect()
}

function rowOfOpenIssue(list: HTMLElement, last: HTMLElement | null): HTMLElement | null {
  const known = last?.isConnected ? last : null
  // An issue can be in several groups: prefer the row it was opened from.
  if (known?.matches('[data-issue-row][aria-current]')) return known
  return list.querySelector<HTMLElement>('[data-issue-row][aria-current]') ?? known
}
