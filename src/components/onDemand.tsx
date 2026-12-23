import { useEffect, useState, type ComponentType, type ReactNode } from 'react'

const parts = new Set<() => Promise<unknown>>()

interface Options {
  /** What to show in the short time until the part is there. */
  fallback?: ReactNode
  /** A hook that says whether the part is wanted. Once shown, it stays, so a dialog can close in its own way. */
  useWanted?: () => boolean
}

const always = () => true

/**
 * A part of the window whose code is not in the first load. `loadPartsWhenIdle` fetches it soon
 * after the start; from then on it renders at once, like any other component. This is not
 * `lazy` with `Suspense`, which shows the fallback for at least a moment, even for loaded code.
 */
export function onDemand<P extends object = object>(
  load: () => Promise<ComponentType<P>>,
  { fallback = null, useWanted = always }: Options = {},
): ComponentType<P> {
  let Part: ComponentType<P> | undefined
  let loading: Promise<void> | undefined
  const loadOnce = () => loading ??= load().then(
    part => { Part = part },
    // The next one who needs it tries again.
    error => { loading = undefined; throw error },
  )
  parts.add(loadOnce)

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
  for (const load of parts) await load()
}

/** Loads the parts one after the other while the window has nothing else to do. */
export function loadPartsWhenIdle(): () => void {
  let isStopped = false
  // WebKit has no requestIdleCallback.
  const whenIdle = (run: () => void) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 })
    else setTimeout(run, 50)
  }
  const waiting = parts.values()
  const next = () => {
    // Reaches the parts that a loaded one brings, too.
    const load = waiting.next().value
    // A part that cannot be loaded now says so when it is needed.
    if (load && !isStopped) void load().catch(() => {}).then(() => whenIdle(next))
  }
  whenIdle(next)
  return () => { isStopped = true }
}
