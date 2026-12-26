import { useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { Button } from './Button'
import { Icon, type IconName } from './Icon'
import { Menu, MenuItem } from './Menu'
import { Tabs } from './Tabs'

export interface OverflowTab {
  id: string
  label: string
  icon: IconName
  /** Stays in view at the end of the row. For one tab, the last one. */
  pinned?: boolean
}

interface OverflowTabsProps {
  label: string
  tabs: readonly OverflowTab[]
  active: string
  onOpen: (id: string) => void
  /** Marks the tabs for tours. */
  tour?: string
  className?: string
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, at) => id === b[at])

/**
 * A row of many tabs. Those that do not fit are listed in the menu behind More. Goes inside Tabs.Root.
 * All tabs stay in the row, which scrolls, so that the arrow keys reach each of them.
 */
export function OverflowTabs({ label, tabs, active, onOpen, tour, className }: OverflowTabsProps) {
  const row = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState<string[]>([])
  const [open, setOpen] = useState(false)

  const measure = useCallback(() => {
    if (!row.current || !list.current) return
    // Compared with the whole row: More takes room itself, and would otherwise come and go without end.
    const fits = list.current.scrollWidth <= row.current.clientWidth
    const [start, end] = room(list.current)
    const next = fits ? [] : tabsIn(list.current)
      .filter(tab => { const { left, right } = tab.getBoundingClientRect(); return left < start - 1 || right > end + 1 })
      .map(tab => tab.dataset.tabId!)
    setCut(before => same(before, next) ? before : next)
  }, [])

  useEffect(() => {
    const resize = new ResizeObserver(measure)
    if (row.current) resize.observe(row.current)
    if (list.current) {
      resize.observe(list.current)
      // The labels change their width with the text size and when the font has loaded.
      for (const tab of list.current.children) resize.observe(tab)
    }
    return () => resize.disconnect()
  }, [measure, tabs])

  // A link, the menu and the arrow keys can open a tab that is cut off. More can also appear in front of it.
  const isOverfull = cut.length > 0
  useEffect(() => {
    const tab = list.current && tabsIn(list.current).find(({ dataset }) => dataset.tabId === active)
    if (!tab) return
    const [start, end] = room(list.current!)
    const { left, right } = tab.getBoundingClientRect()
    if (right > end) list.current!.scrollLeft += right - end
    else if (left < start) list.current!.scrollLeft -= start - left
  }, [active, isOverfull])

  return (
    <div ref={row} className={cn('flex items-center border-b border-(--color-border)', className)}>
      <Tabs.List ref={list} aria-label={label} onScroll={measure} className="min-w-0 flex-1 gap-1 border-b-0">
        {tabs.map(tab => (
          <Tabs.Trigger
            key={tab.id}
            value={tab.id}
            data-tab-id={tab.id}
            data-pinned={tab.pinned || undefined}
            data-tour={tour}
            data-tour-item={tab.id}
            className={cn(
              'px-2.5 py-2 -outline-offset-2',
              tab.pinned && 'sticky right-0 ml-auto bg-(--color-bg)',
              // Half a tab beside the pinned one looks broken. The menu lists it, and it can still get the focus.
              cut.includes(tab.id) && 'opacity-0',
            )}
          >
            <Icon name={tab.icon} size="sm" />
            {tab.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {(isOverfull || open) && (
        <Menu
          open={open}
          onOpenChange={setOpen}
          label="More tabs"
          align="end"
          isTall
          trigger={<Button size="sm" variant="ghost" aria-label="More tabs" className="ml-1 shrink-0" trailingIcon={<Icon name="ChevronDown" size="sm" />}>More</Button>}
        >
          {tabs.filter(tab => cut.includes(tab.id)).map(tab => (
            <MenuItem key={tab.id} icon={tab.icon} onSelect={() => onOpen(tab.id)}>{tab.label}</MenuItem>
          ))}
        </Menu>
      )}
    </div>
  )
}

/** The tabs that scroll. */
const tabsIn = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>('[data-tab-id]:not([data-pinned])')]

/** Where the scrolling tabs can be seen: from the start of the list to the pinned tab. */
function room(list: HTMLElement): [number, number] {
  const { left, right } = list.getBoundingClientRect()
  return [left, list.querySelector('[data-pinned]')?.getBoundingClientRect().left ?? right]
}
