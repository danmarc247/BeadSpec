import { useCallback, useEffect, useRef, useState } from 'react'
import { countFor, isMet, type SampleHandle, type SampleOptions } from '../../lib/learn/sample'
import type { Step } from '../../lib/learn'
import { sampleAddress } from '../../sample/options'

const STARTS_WITHIN_MS = 30_000

/** `moving`: the app is there, and goes to the place of the step. */
export type SampleStatus = 'starting' | 'moving' | 'ready' | 'failed'

/** The handle of the app in the frame, as soon as it has started. Rejects when it does not. */
async function started(frame: HTMLIFrameElement, signal: AbortSignal): Promise<SampleHandle> {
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
 * Runs the sample app in a frame and follows what the reader does in it. Every step starts
 * from the same state: when the reader changed something that the step needs, the sample starts again.
 */
export function useSample(step: Step, options: Omit<SampleOptions, 'changes'>, onDone: () => void) {
  const frame = useRef<HTMLIFrameElement>(null)
  const handle = useRef<SampleHandle | null>(null)
  const [starts, setStarts] = useState(0)
  const [status, setStatus] = useState<SampleStatus>('starting')
  const [isDone, setDone] = useState(false)
  const report = useRef(onDone)
  useEffect(() => { report.current = onDone })

  const address = sampleAddress({ ...options, changes: step.changes ?? [] })
  const isCheck = step.id === 'check'

  // The frame loads when its key changes; see frameKey below.
  useEffect(() => {
    const abort = new AbortController()
    let stop: (() => void) | undefined
    const run = async () => {
      const element = frame.current!
      setDone(false)
      setStatus(typeof element.contentWindow?.__BEADSPEC_SAMPLE__ === 'object' ? 'moving' : 'starting')
      const isNew = element.dataset.used === undefined
      let sample = await started(element, abort.signal)
      const enter = async () => {
        const isShown = await sample.show(step.place, !isCheck)
        const state = sample.state()
        return isShown && !isMet(step.goal, state, countFor(step.goal, state))
      }
      element.dataset.used = ''
      if (!(await enter()) && !isNew && !abort.signal.aborted) {
        setStatus('starting')
        element.contentWindow!.__BEADSPEC_SAMPLE__ = 'starting'
        element.contentWindow!.location.reload()
        sample = await started(element, abort.signal)
        await enter()
      }
      if (abort.signal.aborted) return
      handle.current = sample
      const before = countFor(step.goal, sample.state())
      stop = sample.watch(() => {
        if (!isMet(step.goal, sample.state(), before)) return
        stop?.()
        setDone(true)
        report.current()
      })
      setStatus('ready')
    }
    run().catch(error => {
      if (abort.signal.aborted) return
      console.error(error)
      setStatus('failed')
    })
    return () => {
      abort.abort()
      stop?.()
      handle.current = null
    }
  }, [step, address, isCheck, starts])

  return {
    frame,
    address,
    /** A new key loads the frame anew. */
    frameKey: `${address} ${starts}`,
    status,
    isDone,
    restart: useCallback(() => setStarts(count => count + 1), []),
    point: useCallback(() => handle.current?.point(), []),
    handle,
  }
}
