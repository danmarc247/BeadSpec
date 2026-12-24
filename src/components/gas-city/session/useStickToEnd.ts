import { useLayoutEffect, useRef } from 'react'

const NEAR = 24

/** Follows new text at the end of a scrolling element, unless the user has scrolled up to read. */
export function useStickToEnd<T extends HTMLElement>(content: unknown) {
  const element = useRef<T>(null)
  const isAtEnd = useRef(true)
  useLayoutEffect(() => {
    if (element.current && isAtEnd.current) element.current.scrollTop = element.current.scrollHeight
  }, [content])
  const onScroll = () => {
    const { current } = element
    if (current) isAtEnd.current = current.scrollHeight - current.scrollTop - current.clientHeight < NEAR
  }
  return { ref: element, onScroll }
}
