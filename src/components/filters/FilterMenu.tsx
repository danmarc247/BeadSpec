import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { fold } from '../../lib/view-filters'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { fieldClass } from './fieldClass'

interface FilterMenuProps {
  /** Text on the button, and the name of the menu. */
  label: string
  /** The name for screen readers, where the text alone does not tell several buttons apart. */
  name?: string
  /** Number of selected values. */
  selected?: number
  icon?: IconName
  className?: string
  /** Gets a function that closes the menu. */
  children: (close: () => void) => ReactNode
}

/** A button that opens a small panel. Escape closes it and returns to the button. */
export function FilterMenu({ label, name = label, selected = 0, icon, className, children }: FilterMenuProps) {
  const [open, setOpen] = useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="xs"
          aria-label={selected > 0 ? `${name}, ${selected} selected` : name}
          leadingIcon={icon && <Icon name={icon} size="sm" />}
          trailingIcon={<Icon name="ChevronDown" size="sm" className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-180')} />}
          className={cn(
            'max-w-full border-(--color-border-strong) bg-(--color-surface) hover:bg-(--color-surface-hi)',
            selected > 0 && 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)',
            className,
          )}
        >
          <span className="truncate">{label}</span>
          {/* The space separates name and number for speech input. It takes no room. */}
          {selected > 0 && ' '}
          {selected > 0 && <span className="font-semibold tabular-nums">{selected}</span>}
        </Button>
      </Popover.Trigger>
      <Popover.Content
        align="start"
        collisionPadding={8}
        aria-label={name}
        className="w-max max-w-[min(16rem,calc(100vw-1rem))] p-1"
      >
        {children(() => setOpen(false))}
      </Popover.Content>
    </Popover.Root>
  )
}

export interface MenuOption {
  value: string
  label: string
  count?: number
}

interface OptionListProps {
  label: string
  options: readonly MenuOption[]
  selected: readonly string[]
  /** Several values can be on at the same time. */
  multiple?: boolean
  onSelect: (value: string) => void
}

/** With more options than this, the list gets its own search box. */
const SEARCH_FROM = 9
const MAX_SHOWN = 100

/** Options to check or choose from. The arrow keys move between them; Tab leaves the list. */
export function OptionList({ label, options, selected, multiple = false, onSelect }: OptionListProps) {
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const text = fold(query.trim())
  const matching = text ? options.filter(option => fold(option.label).includes(text)) : options
  const shown = matching.slice(0, MAX_SHOWN)
  const inTabOrder = shown.find(option => option.value === current)
    ?? shown.find(option => selected.includes(option.value))
    ?? shown[0]

  function moveFocus(event: KeyboardEvent) {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-option]') ?? [])]
    const at = items.indexOf(event.target as HTMLElement)
    const next = {
      ArrowDown: at + 1,
      ArrowUp: at === -1 ? items.length - 1 : at - 1,
      // In the search box these two move the cursor.
      ...(at !== -1 && { Home: 0, End: items.length - 1 }),
    }[event.key]
    if (next === undefined || items.length === 0) return
    event.preventDefault()
    items[(next + items.length) % items.length].focus()
  }

  return (
    <>
      {options.length >= SEARCH_FROM && (
        <input
          type="text"
          aria-label={`Find in ${label}`}
          placeholder="Find…"
          value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={moveFocus}
          // The menu keeps its width while the list gets shorter.
          className={cn(fieldClass, 'mb-1 w-full min-w-60')}
        />
      )}
      <div ref={listRef} role={multiple ? 'group' : 'radiogroup'} aria-label={label}>
        {shown.map(option => {
          const isOn = selected.includes(option.value)
          return (
            <Button
              key={option.value}
              data-option
              variant="ghost"
              size="xs"
              role={multiple ? 'checkbox' : 'radio'}
              aria-checked={isOn}
              aria-label={option.count === undefined ? option.label : `${option.label}, ${option.count}`}
              tabIndex={option === inTabOrder ? 0 : -1}
              onFocus={() => setCurrent(option.value)}
              onKeyDown={moveFocus}
              onClick={() => onSelect(option.value)}
              className="flex h-auto min-h-7 w-full justify-start gap-2 rounded px-2 py-1 text-left font-normal text-(--color-fg) focus-visible:outline-offset-[-2px]"
            >
              <span
                className={cn(
                  'flex h-3.5 w-3.5 shrink-0 items-center justify-center border',
                  multiple ? 'rounded' : 'rounded-full',
                  isOn ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)',
                )}
              >
                {isOn && (multiple
                  ? <Icon name="Check" strokeWidth={3} className="h-2.5 w-2.5" />
                  : <span className="h-1.5 w-1.5 rounded-full bg-(--color-accent-fg)" />)}
              </span>
              <span className="min-w-0 flex-1 break-words whitespace-normal">{option.label}</span>
              {option.count !== undefined && <span className="text-(--color-fg-muted) tabular-nums">{option.count}</span>}
            </Button>
          )
        })}
      </div>
      {matching.length === 0 && <p className="px-2 py-1.5 text-xs text-(--color-fg-muted)">No match</p>}
      {matching.length > shown.length && (
        <p className="px-2 py-1.5 text-xs text-(--color-fg-muted)">{matching.length - shown.length} more. Type to find them.</p>
      )}
    </>
  )
}
