import { cn } from '../../lib/cn'
import { Button } from './Button'

export interface SwitchProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** Shown as it is, but it cannot be changed. The reason belongs next to it. */
  locked?: boolean
  className?: string
}

export function Switch({ label, checked, onChange, locked, className }: SwitchProps) {
  return (
    <Button
      variant="ghost"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      aria-disabled={locked || undefined}
      onClick={() => { if (!locked) onChange(!checked) }}
      className={cn(
        'h-6 w-10 justify-start rounded-full p-0 motion-reduce:transition-none',
        checked
          ? 'border-(--color-accent) bg-(--color-accent) hover:bg-(--color-accent-hover)'
          : 'border-(--color-border-control) bg-transparent hover:bg-(--color-surface-hi)',
        locked && 'cursor-default opacity-50',
        className,
      )}
    >
      <span
        className={cn(
          'mx-0.5 block h-4 w-4 rounded-full transition-transform duration-(--dur-1) motion-reduce:transition-none',
          checked ? 'translate-x-4 bg-(--color-accent-fg)' : 'bg-(--color-fg-subtle)',
        )}
      />
    </Button>
  )
}
