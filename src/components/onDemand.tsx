import { useEffect, useState, type ComponentType, type ReactNode } from 'react'

const allParts = new Set<() => Promise<unknown>>()
const idleParts = new Set<() => Promise<unknown>>()

interface Options {
  /** What to show in the short time until the part is there. */
  fallback?: ReactNode
  /** A hook that says whether the part is wanted. Once shown, it stays, so a dialog can close in its own way. */
  useWanted?: () => boolean
  /** Whether `loadPartsWhenIdle` may warm this chunk in the background. Set false for large optional views like Help. */
  prefetch?: boolean
}

const always = () => true

/** WebKit has no requestIdleCallback; wait long enough for initial paint and interaction to settle. */
const WEBKIT_IDLE_FALLBACK_MS = 1500
/** Short pause between subsequent chunks once idle prefetching has started on WebKit. */
const WEBKIT_NEXT_CHUNK_MS = 150
const IDLE_TIMEOUT_MS = 2000

/**
 * A part of the window whose code is not in the first load. `loadPartsWhenIdle` fetches it after
 * startup settles; from then on it renders at once, like any other component. This is not
 * `lazy` with `Suspense`, which shows the fallback for at least a moment, even for loaded code.
 */
export function onDemand<P extends object = object>(
  load: () => Promise<ComponentType<P>>,
  { fallback = null, useWanted = always, prefetch = true }: Options = {},
): ComponentType<P> {
  let Part: ComponentType<P> | undefined
  let loading: Promise<void> | undefined
  const loadOnce = () => loading ??= load().then(
    part => { Part = part },
    // The next one who needs it tries again.
    error => { loading = undefined; throw error },
  )
  allParts.add(loadOnce)
  if (prefetch) idleParts.add(loadOnce)

  return function OnDemand(props: P) {
    const wantedNow = useWanted()
    const [wanted, setWanted] = useState(wantedNow)
    const [isLoaded, setLoaded] = useState(Part !== undefined)
    const [problem, setProblem] = useState<{ error: unknown } | null>(null)
    if (wantedNow && !wanted) setWanted(true)

    useEffect(() => {
      if (!wanted || isLoaded) return
      let isGone = false
      loadOnce().then(
        () => { if (!isGone) setLoaded(true) },
        (error: unknown) => { if (!isGone) setProblem({ error }) },
      )
      return () => { isGone = true }
    }, [wanted, isLoaded])

    if (problem) throw problem.error
    if (!wanted) return null
    return Part ? <Part {...props} /> : fallback
  }
}

export async function loadAllParts() {
  // A part can bring further ones, which this loop reaches too.
  for (const load of allParts) await load()
}

/** Loads prefetchable parts one after another after window load and initial paint settle. */
export function loadPartsWhenIdle(): () => void {
  let isStopped = false
  let timerId: ReturnType<typeof setTimeout> | undefined
  let idleId: number | undefined
  let rafId: number | undefined
  let loadHandler: (() => void) | undefined

  const cancelPending = () => {
    if (timerId !== undefined) { clearTimeout(timerId); timerId = undefined }
    if (idleId !== undefined && typeof cancelIdleCallback === 'function') { cancelIdleCallback(idleId); idleId = undefined }
    if (rafId !== undefined && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(rafId); rafId = undefined }
    if (loadHandler && typeof window !== 'undefined') {
      window.removeEventListener('load', loadHandler)
      loadHandler = undefined
    }
  }

  const whenIdle = (run: () => void, fallbackMs: number) => {
    if (isStopped) return
    if (typeof requestIdleCallback === 'function') {
      idleId = requestIdleCallback(() => {
        idleId = undefined
        if (!isStopped) run()
      }, { timeout: IDLE_TIMEOUT_MS })
    } else {
      timerId = setTimeout(() => {
        timerId = undefined
        if (!isStopped) run()
      }, fallbackMs)
    }
  }

  const waiting = idleParts.values()
  const next = () => {
    // Reaches the parts that a loaded one brings, too.
    const load = waiting.next().value
    // A part that cannot be loaded now says so when it is needed.
    if (load && !isStopped) void load().catch(() => {}).then(() => whenIdle(next, WEBKIT_NEXT_CHUNK_MS))
  }

  const afterPaint = () => {
    if (isStopped) return
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        rafId = undefined
        whenIdle(next, WEBKIT_IDLE_FALLBACK_MS)
      })
    } else {
      whenIdle(next, WEBKIT_IDLE_FALLBACK_MS)
    }
  }

  if (typeof document !== 'undefined' && document.readyState !== 'complete' && typeof window !== 'undefined') {
    loadHandler = () => {
      loadHandler = undefined
      afterPaint()
    }
    window.addEventListener('load', loadHandler, { once: true })
  } else {
    afterPaint()
  }

  return () => {
    isStopped = true
    cancelPending()
  }
}
