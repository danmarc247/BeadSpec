import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface ChoiceProps {
  /** Shared by all choices of one question. */
  name: string
  value: string
  checked: boolean
  onChoose: (value: string) => void
  /** Show the round mark. Without it, the frame alone marks the choice. */
  mark?: boolean
  className?: string
  children: ReactNode
}

/** One answer of a radio group, as large as its content. The browser does the arrow keys. */
export function Choice({ name, value, checked, onChoose, mark = true, className, children }: ChoiceProps) {
  return (
    <label
      className={cn(
        'relative flex cursor-default items-center gap-3 rounded-lg px-4 py-3 text-sm text-(--color-fg) ring-1 ring-inset transition-colors duration-(--dur-1) motion-reduce:transition-none',
        'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--color-accent-text)',
        checked ? 'bg-(--color-accent-subtle) ring-(--color-accent-border)' : 'bg-(--color-surface) ring-(--color-border) hover:bg-(--color-surface-hi)',
        className,
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onChoose(value)} className="pointer-events-none absolute inset-0 m-0 h-full w-full opacity-0" />
      {children}
      {mark && <RadioMark checked={checked} />}
    </label>
  )
}

export function RadioMark({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
        checked ? 'border-(--color-accent) bg-(--color-accent)' : 'border-(--color-border-control)',
      )}
    >
      {checked && <span className="h-2 w-2 rounded-full bg-(--color-accent-fg)" />}
    </span>
  )
}
