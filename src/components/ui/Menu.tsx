import { createContext, useContext, useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { cn } from '../../lib/cn'
import { noteOpener } from './returnFocus'
import { Button } from './Button'
import { Icon, type IconName } from './Icon'
import { Kbd } from './Kbd'

interface MenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  /** The button that opens the menu. */
  trigger?: ReactNode
  /** Opens at this place instead, for a right click. */
  point?: { x: number; y: number } | null
  align?: 'start' | 'end'
  /** Shows all entries if the window is high enough, for a menu with a fixed number of them. */
  isTall?: boolean
  /** Changes when the menu shows another page, so that the first entry gets the focus again. */
  page?: string
  /** Escape and Left on a page below the first one. Without it, Escape closes the menu. */
  onBack?: () => void
  children: ReactNode
}

const CloseMenu = createContext<() => void>(() => {})

const itemsOf = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLElement>('[role^=menuitem]')]

/** A menu that opens from a button or at the pointer. Arrow keys, Home, End and first letters move in it. */
export function Menu({ open, onOpenChange, label, trigger, point, align = 'start', isTall, page = '', onBack, children }: MenuProps) {
  const menu = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const openedFrom = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (open) openedFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }, [open])

  useEffect(() => {
    typed.current = { text: '', at: 0 }
    if (open && menu.current) itemsOf(menu.current)[0]?.focus()
  }, [open, page])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = itemsOf(event.currentTarget)
    const at = items.indexOf(document.activeElement as HTMLElement)
    const move = (to: number) => { event.preventDefault(); items[(to + items.length) % items.length]?.focus() }
    if (event.key === 'ArrowDown') move(at + 1)
    else if (event.key === 'ArrowUp') move(at < 0 ? -1 : at - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(-1)
    else if (event.key === 'Tab') event.preventDefault()
    else if (event.key === 'ArrowRight') {
      if (items[at]?.getAttribute('aria-haspopup') === 'menu') { event.preventDefault(); items[at].click() }
    } else if (onBack && (event.key === 'ArrowLeft' || event.key === 'Escape')) {
      event.preventDefault()
      event.stopPropagation()
      onBack()
    } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      const text = (now - typed.current.at < 700 ? typed.current.text : '') + event.key.toLowerCase()
      typed.current = { text, at: now }
      const from = text.length === 1 ? at + 1 : Math.max(at, 0)
      const found = [...items.slice(from), ...items.slice(0, from)].find(item => item.textContent?.trim().toLowerCase().startsWith(text))
      event.preventDefault()
      found?.focus()
    }
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <PopoverPrimitive.Trigger asChild aria-haspopup="menu">{trigger}</PopoverPrimitive.Trigger>}
      {point && <PopoverPrimitive.Anchor style={{ position: 'fixed', left: point.x, top: point.y }} />}
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          ref={menu}
          role="menu"
          aria-label={label}
          // Beside the pointer, it moves up when there is too little room below.
          side={point ? 'right' : 'bottom'}
          align={align}
          sideOffset={point ? 2 : 6}
          collisionPadding={8}
          onOpenAutoFocus={event => {
            event.preventDefault()
            if (!menu.current) return
            noteOpener(menu.current, document.activeElement)
            itemsOf(menu.current)[0]?.focus()
          }}
          onCloseAutoFocus={event => {
            // Without a button Radix has nothing to go back to. A dialog opened from the menu keeps the focus.
            if (!trigger) {
              event.preventDefault()
              if (document.activeElement === document.body) openedFrom.current?.focus()
            }
          }}
          onKeyDown={onKeyDown}
          onContextMenu={event => event.preventDefault()}
          className={cn(
            'raised z-[60] w-64 overflow-y-auto rounded-lg border border-transparent bg-(--color-surface-raised) p-1 text-(--color-fg) shadow-(--shadow-popover)',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 duration-(--dur-1) motion-reduce:animate-none',
            isTall ? 'max-h-(--radix-popover-content-available-height)' : 'max-h-[min(26rem,var(--radix-popover-content-available-height))]',
          )}
        >
          <CloseMenu.Provider value={() => onOpenChange(false)}>{children}</CloseMenu.Provider>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}

interface MenuItemProps {
  icon?: IconName
  shortcut?: string
  /** Why it cannot be used. The entry stays in reach, so that the reason can be read. */
  reason?: string | null
  /** Marks the current choice in a list of values. */
  checked?: boolean
  /** Leads to another page of the menu. */
  opensPage?: boolean
  /** Removes something: kept apart from the other entries. */
  danger?: boolean
  /** Leave the menu open; for entries that change its page. */
  keepOpen?: boolean
  onSelect: () => void
  children: ReactNode
}

export function MenuItem({ icon, shortcut, reason, checked, opensPage, danger, keepOpen = opensPage, onSelect, children }: MenuItemProps) {
  const close = useContext(CloseMenu)
  return (
    <Button
      variant="ghost"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      aria-haspopup={opensPage ? 'menu' : undefined}
      aria-disabled={reason ? true : undefined}
      tabIndex={-1}
      onMouseEnter={event => event.currentTarget.focus()}
      onClick={() => {
        if (reason) return
        if (!keepOpen) close()
        onSelect()
      }}
      className={cn(
        'h-auto min-h-(--control-h) w-full justify-start gap-2 border-0 px-2 py-1 text-left text-sm font-normal whitespace-normal text-(--color-fg)',
        'focus:bg-(--color-surface-active) focus-visible:outline-none',
        danger && !reason && 'text-(--color-danger-fg) hover:text-(--color-danger-fg)',
        reason && 'cursor-default text-(--color-fg-subtle) hover:text-(--color-fg-subtle)',
      )}
    >
      {icon && <Icon name={icon} size="sm" className={cn('shrink-0', danger && !reason ? 'text-(--color-danger-fg)' : 'text-(--color-fg-subtle)')} />}
      <span className="min-w-0 flex-1 break-words">
        {children}
        {reason && <span className="block text-xs">{reason}</span>}
      </span>
      {checked && <Icon name="Check" size="sm" className="shrink-0" />}
      {shortcut && !reason && <Kbd>{shortcut}</Kbd>}
      {opensPage && !reason && <Icon name="ChevronRight" size="sm" className="shrink-0 text-(--color-fg-subtle)" />}
    </Button>
  )
}

export function MenuHeading({ children }: { children: ReactNode }) {
  return <div className="truncate px-2 py-1.5 text-xs text-(--color-fg-subtle)">{children}</div>
}

export function MenuSeparator() {
  return <div role="separator" className="my-1 border-t border-(--color-border)" />
}
