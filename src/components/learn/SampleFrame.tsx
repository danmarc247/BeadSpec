import { useEffect, useState, type RefObject } from 'react'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import type { SampleStatus } from './useSample'

/** The app needs this width. In a narrower window it is drawn smaller. */
const MIN_WIDTH = 860

interface SampleFrameProps {
  frame: RefObject<HTMLIFrameElement | null>
  frameKey: string
  address: string
  status: SampleStatus
  note?: string
  onRestart: () => void
}

/** The real app on the sample project, in a frame of its own. */
export function SampleFrame({ frame, frameKey, address, status, note, onRestart }: SampleFrameProps) {
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!box) return
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => setSize({ width, height }))
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])
  const scale = size.width > 0 ? Math.min(1, size.width / MIN_WIDTH) : 1

  return (
    <section aria-label="Sample project" className="flex min-h-0 min-w-0 flex-1 flex-col bg-(--color-bg)">
      <div className="flex shrink-0 items-start gap-x-3 border-b border-(--color-border) px-4 py-2 text-xs text-(--color-fg-muted)">
        <Icon name="FlaskConical" size="sm" className="mt-1 shrink-0" />
        <p className="min-w-0 flex-1 py-0.5">
          <span className="font-medium text-(--color-fg)">Sample project Harbor.</span> Nothing you do here changes your own projects.{note && ` ${note}`}
        </p>
        <Button size="xs" variant="ghost" className="-my-0.5 shrink-0" disabled={status === 'starting' || status === 'moving'} onClick={onRestart}>Start step again</Button>
      </div>
      <div ref={setBox} className="relative min-h-0 flex-1 overflow-hidden">
        {status !== 'failed' && (
          <iframe
            key={frameKey}
            ref={frame}
            src={address}
            title="BeadSpec with the sample project Harbor"
            className={cn('origin-top-left border-0', status === 'starting' && 'invisible', status === 'moving' && 'pointer-events-none')}
            style={{ width: size.width / scale, height: size.height / scale, transform: scale < 1 ? `scale(${scale})` : undefined }}
          />
        )}
        {status === 'starting' && (
          <p className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-(--color-fg-muted)">
            <Icon name="Loader2" size="sm" className="animate-spin motion-reduce:animate-none" />Opening the sample project
          </p>
        )}
        {status === 'failed' && (
          <ErrorState title="The sample project did not open" description="You can read the steps without it. Your own project is not affected." retry={onRestart} />
        )}
      </div>
    </section>
  )
}
