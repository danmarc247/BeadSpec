import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import type { DeltaOperation } from '../../lib/openspec/parseSpec'
import type { ReviewState } from '../../lib/openspec/review'
import type { ExplainedIssue } from '../../lib/openspec/validation'
import { Icon, type IconName } from '../ui/Icon'

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

const TONES: Record<Tone, string> = {
  neutral: 'border-(--color-border-strong) bg-(--color-surface-hi)/60',
  info: 'border-(--color-info)/40 bg-(--color-info)/10',
  success: 'border-(--color-success)/40 bg-(--color-success)/10',
  warning: 'border-(--color-warning)/40 bg-(--color-warning)/10',
  danger: 'border-(--color-danger)/40 bg-(--color-danger)/10',
}
const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-(--color-fg-subtle)',
  info: 'text-(--color-info)',
  success: 'text-(--color-success)',
  warning: 'text-(--color-warning)',
  danger: 'text-(--color-danger)',
}

export function Chip({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={cn('inline-flex flex-shrink-0 items-center gap-1 rounded border px-1.5 py-px text-2xs font-medium leading-4 text-(--color-fg)', TONES[tone], className)}>
      {children}
    </span>
  )
}

const NOTICE_ICONS: Record<Tone, IconName> = {
  neutral: 'Info', info: 'Info', success: 'CircleCheck', warning: 'TriangleAlert', danger: 'CircleAlert',
}

/** A short message with an icon. `role` makes screen readers announce it when it appears. */
export function Notice({ tone = 'info', role, action, className, children }: {
  tone?: Tone; role?: 'alert' | 'status'; action?: ReactNode; className?: string; children: ReactNode
}) {
  return (
    <div role={role} className={cn('flex items-start gap-2 rounded-md border px-3 py-2 text-sm text-(--color-fg)', TONES[tone], className)}>
      <Icon name={NOTICE_ICONS[tone]} className={cn('mt-0.5 flex-shrink-0', TONE_TEXT[tone])} />
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {action}
    </div>
  )
}

const OPERATIONS: Record<DeltaOperation, { label: string; tone: Tone }> = {
  added: { label: 'New', tone: 'success' },
  modified: { label: 'Changed', tone: 'info' },
  removed: { label: 'Removed', tone: 'danger' },
  renamed: { label: 'Renamed', tone: 'neutral' },
}

export const OperationChip = ({ operation }: { operation: DeltaOperation }) =>
  <Chip tone={OPERATIONS[operation].tone}>{OPERATIONS[operation].label}</Chip>

const STATES: Record<ReviewState, { icon: IconName; label: string; tone: Tone }> = {
  open: { icon: 'Circle', label: 'Not accepted yet', tone: 'neutral' },
  accepted: { icon: 'CircleCheck', label: 'Accepted', tone: 'success' },
  changed: { icon: 'CircleAlert', label: 'Changed since you accepted it', tone: 'warning' },
}

export const StateIcon = ({ state, className }: { state: ReviewState; className?: string }) =>
  <Icon name={STATES[state].icon} aria-label={STATES[state].label} role="img" className={cn('flex-shrink-0', TONE_TEXT[STATES[state].tone], className)} />

const LEVELS: Record<ExplainedIssue['level'], Tone> = { error: 'danger', warning: 'warning', info: 'neutral' }

export function IssueNotice({ issue, action }: { issue: ExplainedIssue; action?: ReactNode }) {
  return (
    <Notice tone={LEVELS[issue.level]} action={action}>
      {issue.text}
      {issue.original && (
        <details className="mt-1 text-xs text-(--color-fg-muted)">
          <summary className="cursor-pointer">Message from OpenSpec</summary>
          <p className="mt-1 whitespace-pre-wrap font-mono">{issue.original}</p>
        </details>
      )}
    </Notice>
  )
}

export function ProgressBar({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const percent = max === 0 ? 0 : (value / max) * 100
  return (
    <div
      role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}
      className={cn('h-1.5 overflow-hidden rounded-full bg-(--color-surface-hi)', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none', value === max ? 'bg-(--color-success)' : 'bg-(--color-accent)')}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

export const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-(--color-border-strong) bg-(--color-surface-hi) px-1 font-mono text-2xs leading-none text-(--color-fg)">
    {children}
  </kbd>
)

export function Section({ title, aside, tour, children }: { title: string; aside?: ReactNode; tour?: string; children: ReactNode }) {
  return (
    <section data-tour={tour}>
      <div className="mb-2 flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-(--color-fg)">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}
