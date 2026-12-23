import { Icon } from '../../ui/Icon'

export function SearchField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="relative w-full max-w-xs">
      <Icon name="Search" size="sm" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-(--color-fg-subtle)" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={event => onChange(event.target.value)}
        className="h-8 w-full rounded-md border border-(--color-border-strong) bg-(--color-bg) pl-8 pr-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle)"
      />
    </div>
  )
}
