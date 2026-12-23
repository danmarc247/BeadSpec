import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** Number of the current run. 0 while the picture stands still. */
const Run = createContext(0)

/**
 * Around a picture with FlowLines. A dot travels along each line, one line after the other: once when
 * the picture comes into view, and again on hover or focus. It never goes on by itself for more than
 * five seconds, so it needs no pause button. The movement itself is CSS, in index.css.
 */
export function Flow({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = useRef(false)
  const runs = useRef(0)
  const [run, setRun] = useState(0)

  const play = () => {
    if (!visible.current || document.hidden || ref.current?.querySelector('.flow-dot')) return
    setRun(++runs.current)
  }

  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      visible.current = entries[entries.length - 1].isIntersecting
      if (visible.current && !document.hidden) setRun(++runs.current)
      else setRun(0)
    }, { threshold: 0.4 })
    observer.observe(ref.current!)
    const stopHidden = () => { if (document.hidden) setRun(0) }
    document.addEventListener('visibilitychange', stopHidden)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', stopHidden)
    }
  }, [])

  const focusEntered = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) play()
  }
  return (
    <div ref={ref} className={className} onPointerEnter={play} onFocus={focusEntered}>
      <Run.Provider value={run}>{children}</Run.Provider>
    </div>
  )
}

type Way = 'forward' | 'back'
const WAYS: Record<Way | 'both', readonly Way[]> = { forward: ['forward'], back: ['back'], both: ['forward', 'back'] }

/**
 * An arrow drawn between two parts, down by default. Add `@…:flow-right` for the width from which the
 * parts are next to each other. Say what it means in text beside it: screen readers skip the line.
 */
export function FlowLine({ step, direction = 'forward', beside = false, className }: {
  /** Its turn in the movement, from 0. */
  step: number
  direction?: Way | 'both'
  /** The parts are next to each other at every width. */
  beside?: boolean
  className?: string
}) {
  const run = useContext(Run)
  return (
    <span aria-hidden data-flow={direction} className={cn(beside ? 'flow-right' : 'flow-down', className)}>
      <span className="flow-rail" />
      {WAYS[direction].map(way => <span key={way} className="flow-head" data-way={way} />)}
      {run > 0 && WAYS[direction].map(way => <Dot key={`${run}-${way}`} way={way} step={step} />)}
    </span>
  )
}

function Dot({ way, step }: { way: Way; step: number }) {
  const [done, setDone] = useState(false)
  if (done) return null
  return <span className="flow-dot" data-way={way} style={{ '--flow-step': step } as CSSProperties} onAnimationEnd={() => setDone(true)} />
}
