import { useEffect, type RefObject } from 'react'
import type { SampleHandle } from '../../lib/learn/sample'

const STARTS_WITHIN_MS = 30_000

/** `moving`: the app is there, and goes to the place of the step. */
export type SampleStatus = 'starting' | 'moving' | 'ready' | 'failed'

/** The handle of the app in the frame, as soon as it has started. Rejects when it does not. */
export async function started(frame: HTMLIFrameElement, signal: AbortSignal): Promise<SampleHandle> {
  const end = Date.now() + STARTS_WITHIN_MS
  while (Date.now() < end && !signal.aborted) {
    // The frame is ours: it has the same origin.
    const sample = frame.contentWindow?.__BEADSPEC_SAMPLE__
    if (typeof sample === 'object') return sample
    if (sample === 'failed') break
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  throw new Error('The sample project did not start')
}

/**
 * F6 goes between the sample and the page around it. The sample is a window of its own, so both
 * listen. `focusPage` puts the focus on the right place of the page.
 */
export function useFrameKey(frame: RefObject<HTMLIFrameElement | null>, status: SampleStatus, focusPage: () => void) {
  useEffect(() => {
    const inner = status === 'ready' ? frame.current?.contentWindow : null
    const swap = (event: KeyboardEvent) => {
      if (event.key !== 'F6') return
      event.preventDefault()
      if (event.view === inner) {
        window.focus()
        focusPage()
      } else inner?.focus()
    }
    window.addEventListener('keydown', swap)
    inner?.addEventListener('keydown', swap)
    return () => {
      window.removeEventListener('keydown', swap)
      inner?.removeEventListener('keydown', swap)
    }
  }, [frame, status, focusPage])
}
