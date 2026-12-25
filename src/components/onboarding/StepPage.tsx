import { useEffect, useRef, type ReactNode } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { useSetup } from './setupContext'

interface Props {
  title: string
  lead: string
  /** Optional one-sentence context explaining what this step does or why it matters. */
  context?: string
  children: ReactNode
  /** A quiet line next to the buttons. */
  note?: ReactNode
  /** The main button. Without it, "Continue" goes to the next page. */
  primary?: { label: string; onClick: () => void; loading?: boolean }
  /** Another way on, to the left of the main button. */
  secondary?: ReactNode
}

/** The layout of every page: heading, one sentence, content, and the way back and on at the bottom. */
export function StepPage({ title, lead, context, children, note, primary, secondary }: Props) {
  const { back, next } = useSetup()
  const heading = useRef<HTMLHeadingElement>(null)
  // A screen reader hears the new page, and the next Tab reaches its first control.
  useEffect(() => { heading.current?.focus() }, [])

  return (
    <>
      {/* The fade says that a long page goes on below. */}
      <div className="min-h-0 flex-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,black_calc(100%-1.25rem),transparent)]">
        <div className="mx-auto w-full max-w-[42.5rem] px-6 pt-[clamp(0.5rem,calc((100vh-35rem)*0.35),5rem)] pb-6 animate-in fade-in-0 duration-(--dur-2) motion-reduce:animate-none">
          <DialogPrimitive.Title asChild>
            <h1 ref={heading} tabIndex={-1} className="text-2xl font-medium tracking-tight text-balance text-(--color-fg) outline-none">{title}</h1>
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className={context ? 'mt-2 max-w-[60ch] text-base text-pretty text-(--color-fg-muted)' : 'mt-2 mb-6 max-w-[60ch] text-base text-pretty text-(--color-fg-muted)'}>{lead}</DialogPrimitive.Description>
          {context && (
            <p className="mt-2 mb-6 max-w-[60ch] text-xs text-pretty text-(--color-fg-subtle)">{context}</p>
          )}
          {children}
        </div>
      </div>
      <footer className="mx-auto flex w-full max-w-[42.5rem] shrink-0 items-center gap-3 px-6 pt-4 pb-6">
        {back && <Button variant="ghost" size="lg" className="-ml-3 px-3" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={back}>Back</Button>}
        {note && <div className="min-w-0 text-xs text-(--color-fg-subtle)">{note}</div>}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {secondary}
          <Button variant="primary" size="lg" loading={primary?.loading} onClick={primary?.onClick ?? next}>{primary?.label ?? 'Continue'}</Button>
        </div>
      </footer>
    </>
  )
}
