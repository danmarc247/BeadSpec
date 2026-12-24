import { useId, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Choice } from '../ui/Choice'
import { Switch } from '../ui/Switch'

/** Settings that belong together, on one panel. */
export function SettingsGroup({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="@container">
      {title && <h4 className="mb-2 text-sm font-medium text-(--color-fg)">{title}</h4>}
      <div className="divide-y divide-(--color-border) rounded-lg border border-transparent bg-(--color-surface) px-4 shadow-(--shadow-panel)">{children}</div>
      {note && <p className="mt-2 text-xs text-(--color-fg-subtle)">{note}</p>}
    </section>
  )
}

interface RowProps {
  /** Also the name by which search and the command palette find the setting. */
  label: string
  description?: ReactNode
  /** For a control that has no name of its own. */
  htmlFor?: string
  /** Put the control below the text instead of next to it. */
  stacked?: boolean
  children: ReactNode
}

export function SettingRow({ label, description, htmlFor, stacked, children }: RowProps) {
  const Label = htmlFor ? 'label' : 'div'
  return (
    <div
      data-setting={label}
      className={cn('flex flex-col gap-2 py-3', !stacked && '@compact:min-h-14 @compact:flex-row @compact:items-center @compact:justify-between @compact:gap-6')}
    >
      <div className="min-w-0">
        <Label htmlFor={htmlFor} className="block text-sm text-(--color-fg)">{label}</Label>
        {description && <div className="mt-0.5 text-xs text-pretty text-(--color-fg-subtle)">{description}</div>}
      </div>
      {children}
    </div>
  )
}

interface SwitchRowProps {
  label: string
  /** The full name for search, the command palette and screen readers, where `label` alone could mean two rows. */
  name?: string
  description?: string
  /** Belongs to the switch above it. */
  nested?: boolean
  locked?: boolean
  checked: boolean
  onChange: (checked: boolean) => void
}

export function SwitchRow({ label, name = label, description, nested, locked, checked, onChange }: SwitchRowProps) {
  // The line of the group comes after the last nested row, so that a part and its tabs read as one.
  return (
    <div data-setting={name} data-nested={nested || undefined} className={cn('flex items-center justify-between gap-6 has-[+[data-nested]]:border-b-0', nested ? 'min-h-9 py-1 pl-6 not-has-[+[data-nested]]:pb-3' : 'min-h-14 py-3')}>
      <div className="min-w-0">
        <div className={cn('text-sm', nested ? 'text-(--color-fg-muted)' : 'text-(--color-fg)')}>{label}</div>
        {description && <div className="mt-0.5 text-xs text-pretty text-(--color-fg-subtle)">{description}</div>}
      </div>
      <Switch label={name} locked={locked} checked={checked} onChange={onChange} />
    </div>
  )
}

interface OptionsProps<T extends string | number> {
  label: string
  options: ReadonlyArray<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
}

/** One of a few short choices, side by side. */
export function Options<T extends string | number>({ label, options, value, onChange }: OptionsProps<T>) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 flex-wrap gap-0.5 rounded-md bg-(--color-bg) p-0.5">
      {options.map(option => (
        <Choice
          key={option.value}
          name={name}
          value={String(option.value)}
          checked={option.value === value}
          mark={false}
          onChoose={() => onChange(option.value)}
          className={cn('justify-center rounded-sm bg-transparent px-3 py-1', option.value === value ? 'bg-(--color-accent-subtle) font-medium' : 'text-(--color-fg-muted) ring-transparent')}
        >
          {option.label}
        </Choice>
      ))}
    </div>
  )
}
