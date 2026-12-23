import { cn } from '../../lib/cn'

export interface SwitchProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  className?: string
}

export function Switch({ label, checked, onChange, className }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors duration-(--dur-1) motion-reduce:transition-none',
        checked
          ? 'border-(--color-accent) bg-(--color-accent) hover:bg-(--color-accent-hover)'
          : 'border-(--color-border-control) bg-transparent hover:bg-(--color-surface-hi)',
        className,
      )}
    >
      <span
        className={cn(
          'mx-0.5 block h-4 w-4 rounded-full transition-transform duration-(--dur-1) motion-reduce:transition-none',
          checked ? 'translate-x-4 bg-(--color-accent-fg)' : 'bg-(--color-fg-subtle)',
        )}
      />
    </button>
  )
}
