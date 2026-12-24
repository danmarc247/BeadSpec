import { useLayoutEffect, useRef } from 'react'

const NEAR = 24

/** Follows new text at the end of a scrolling element, unless the user has scrolled up to read. */
export function useStickToEnd<T extends HTMLElement>(content: unknown) {
  const element = useRef<T>(null)
  const isAtEnd = useRef(true)
  const fromEnd = useRef(0)
  useLayoutEffect(() => {
    const { current } = element
    if (!current) return
    if (isAtEnd.current) current.scrollTop = current.scrollHeight
    // Older text was added above: stay at the text that was in view.
    else if (current.scrollTop === 0) current.scrollTop = current.scrollHeight - fromEnd.current
    fromEnd.current = current.scrollHeight - current.scrollTop
  }, [content])
  const onScroll = () => {
    const { current } = element
    if (!current) return
    fromEnd.current = current.scrollHeight - current.scrollTop
    isAtEnd.current = fromEnd.current - current.clientHeight < NEAR
  }
  return { ref: element, onScroll }
}
