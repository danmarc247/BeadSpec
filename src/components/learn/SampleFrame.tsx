import { useEffect, useState, type RefObject } from 'react'
import { cn } from '../../lib/cn'
import { SAMPLE_PROJECTS, type SampleProjectId } from '../../lib/learn/sample'
import { Button } from '../ui/Button'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import type { SampleStatus } from './sampleStart'

/** The app needs this width. In a narrower window it is drawn smaller. */
const MIN_WIDTH = 860

interface SampleFrameProps {
  frame: RefObject<HTMLIFrameElement | null>
  frameKey: string
  address: string
  status: SampleStatus
  /** Which sample project is loaded. Defaults to Harbor. */
  sample?: SampleProjectId
  /** Optional switcher shown in the bar so users can jump between sample projects. */
  onSwitchSample?: (sample: SampleProjectId) => void
  /** What a change in the sample means. */
  note: string
  restart: { label: string; onClick: () => void }
  back?: { label: string; onClick: () => void }
  /** What still works when the sample does not start. */
  failure: string
}

const SAMPLE_IDS: SampleProjectId[] = ['harbor', 'zipbox']

/** The real app on the sample project, in a frame of its own. */
export function SampleFrame({ frame, frameKey, address, status, sample = 'harbor', onSwitchSample, note, restart, back, failure }: SampleFrameProps) {
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    if (!box) return
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => setSize({ width, height }))
    observer.observe(box)
    return () => observer.disconnect()
  }, [box])
  const scale = size.width > 0 ? Math.min(1, size.width / MIN_WIDTH) : 1
  const current = SAMPLE_PROJECTS[sample]

  return (
    <section aria-label="Sample project" className="flex min-h-0 min-w-0 flex-1 flex-col bg-(--color-bg)">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-(--color-border) px-4 py-2 text-xs text-(--color-fg-muted)">
        <Icon name="FlaskConical" size="sm" className="shrink-0" />
        <p className="min-w-0 flex-1 py-0.5">
          <span className="font-medium text-(--color-fg)">Sample project {current.name}.</span> {note}
        </p>
        {onSwitchSample && (
          <div role="group" aria-label="Choose sample project" className="flex shrink-0 items-center gap-0.5 rounded-md bg-(--color-surface) p-0.5">
            {SAMPLE_IDS.map(id => (
              <Button
                key={id}
                size="xs"
                variant="ghost"
                aria-pressed={sample === id}
                title={SAMPLE_PROJECTS[id].summary}
                onClick={() => onSwitchSample(id)}
                className={cn(
                  'h-auto border-0 px-2 py-0.5 text-xs',
                  sample === id ? 'bg-(--color-surface-hi) text-(--color-fg)' : 'text-(--color-fg-subtle) hover:text-(--color-fg-muted)',
                )}
              >
                {SAMPLE_PROJECTS[id].label}
              </Button>
            ))}
          </div>
        )}
        <Button size="xs" variant="ghost" className="-my-0.5 shrink-0" disabled={status === 'starting' || status === 'moving'} onClick={restart.onClick}>{restart.label}</Button>
        {back && <Button data-sample-back size="xs" className="-my-0.5 shrink-0" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={back.onClick}>{back.label}</Button>}
      </div>
      <div ref={setBox} className="relative min-h-0 flex-1 overflow-hidden">
        {status !== 'failed' && (
          <iframe
            key={frameKey}
            ref={frame}
            src={address}
            title={`BeadSpec+ with the sample project ${current.name}`}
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
          <ErrorState title="The sample project did not open" description={failure} retry={restart.onClick} />
        )}
      </div>
    </section>
  )
}
