import { useState } from 'react'
import { useFeatureFlag } from '../../contexts/SettingsContext'
import { BOARD_BY, BOARD_BY_LABELS } from '../../lib/board'
import { useBoard } from '../../stores/board'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Menu, MenuItem } from '../ui/Menu'
import { Popover } from '../ui/Popover'

export interface PillOption {
  value: string
  label: string
}

export function FilterPill({
  label, options, active, onToggle, counts,
}: {
  label: string
  options: PillOption[]
  active: string[]
  onToggle: (v: string) => void
  counts: Record<string, number>
}) {
  const [open, setOpen] = useState(false)
  const activeCount = active.length

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="xs"
          className={[
            'gap-1 rounded-md px-2 py-1',
            activeCount
              ? 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)'
              : 'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)',
          ].join(' ')}
        >
          <span>{label}</span>
          {activeCount > 0 && (
            <span className="rounded-sm bg-(--color-accent) px-1.5 text-2xs font-semibold leading-4 text-(--color-accent-fg)">
              {activeCount}
            </span>
          )}
          <Icon
            name="ChevronDown"
            size="sm"
            className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </Button>
      </Popover.Trigger>

      <Popover.Content align="start" className="min-w-40 p-0">
        <div className="py-1.5">
          {options.map(opt => {
            const count = counts[opt.value] ?? 0
            const isActive = active.includes(opt.value)
            return (
              <Button
                key={opt.value}
                variant="ghost"
                size="xs"
                role="checkbox"
                aria-checked={isActive}
                onClick={() => onToggle(opt.value)}
                className={[
                  'h-auto w-full justify-start gap-2 rounded-none border-0 px-3 py-1.5 font-normal',
                  isActive
                    ? 'bg-(--color-accent-subtle) text-(--color-fg)'
                    : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi)',
                ].join(' ')}
              >
                <span className={[
                  'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border',
                  isActive ? 'border-(--color-accent) bg-(--color-accent) text-(--color-accent-fg)' : 'border-(--color-border-control)',
                ].join(' ')}>
                  {isActive && <Icon name="Check" size="sm" className="h-2.5 w-2.5" />}
                </span>
                <span className="flex-1 text-left">{opt.label}</span>
                <span className={`text-2xs tabular-nums ${count === 0 ? 'text-(--color-fg-faint)' : 'text-(--color-fg-subtle)'}`}>
                  {count}
                </span>
              </Button>
            )
          })}
        </div>
      </Popover.Content>
    </Popover.Root>
  )
}

/** What the columns of the board stand for. It takes the place of the grouping, which a board has in its columns. */
export function ColumnsMenu() {
  const [open, setOpen] = useState(false)
  const by = useBoard(state => state.by)
  const setBy = useBoard(state => state.setBy)
  const openspec = useFeatureFlag('openspec')
  return (
    <Menu
      open={open} onOpenChange={setOpen} label="Columns"
      trigger={
        <Button
          variant="secondary" size="xs" data-tour="board-columns-by"
          className="gap-1 rounded-md border-(--color-border) bg-(--color-surface-hi) px-2 py-1 text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)"
        >
          <Icon name="Columns3" size="sm" className="h-3 w-3" />
          <span>Columns: {BOARD_BY_LABELS[by]}</span>
          <Icon name="ChevronDown" size="sm" className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </Button>
      }
    >
      {BOARD_BY.filter(value => value !== 'plan' || openspec || by === 'plan').map(value => (
        <MenuItem key={value} checked={value === by} onSelect={() => setBy(value)}>{BOARD_BY_LABELS[value]}</MenuItem>
      ))}
    </Menu>
  )
}
