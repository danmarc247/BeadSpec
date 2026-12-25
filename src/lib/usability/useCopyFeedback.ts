import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 5. Timer-safe clipboard copy hook with auto-resetting accessible feedback
 * and automatic timeout cleanup on unmount.
 */
export function useCopyFeedback(resetMs = 2000) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
  }, [])

  const copy = useCallback(async (key: string, value: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        setCopiedKey(prev => (prev === key ? null : prev))
        timerRef.current = null
      }, resetMs)
      return true
    } catch {
      setCopiedKey(null)
      return false
    }
  }, [resetMs])

  return { copiedKey, copy }
}
