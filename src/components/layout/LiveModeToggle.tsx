import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import { cn } from '../../lib/cn'
import {
  LIVE_MODE_INTERVALS,
  formatSyncAge,
  useLiveModeStore,
  type LiveModeIntervalMs,
} from '../../stores/liveModeStore'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { Tooltip } from '../ui/Tooltip'

function formatCadenceShort(ms: LiveModeIntervalMs): string {
  return `${ms / 1_000}s`
}

function formatCadenceLong(ms: LiveModeIntervalMs): string {
  return `Every ${ms / 1_000} seconds`
}

export function LiveModeToggle() {
  const enabled = useLiveModeStore((s) => s.enabled)
  const intervalMs = useLiveModeStore((s) => s.intervalMs)
  const lastSyncedAt = useLiveModeStore((s) => s.lastSyncedAt)
  const isPausedHidden = useLiveModeStore((s) => s.isPausedHidden)
  const toggle = useLiveModeStore((s) => s.toggle)
  const setIntervalMs = useLiveModeStore((s) => s.setIntervalMs)

  const fetching = useIsFetching()
  const isSyncing = enabled && !isPausedHidden && fetching > 0

  const [menuOpen, setMenuOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [focusedInterval, setFocusedInterval] = useState<LiveModeIntervalMs | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setNow(Date.now())
  }, [lastSyncedAt, enabled, isPausedHidden])

  useEffect(() => {
    if (!menuOpen) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(id)
  }, [menuOpen])

  const shortInterval = formatCadenceShort(intervalMs)
  const syncAge = formatSyncAge(lastSyncedAt, now)

  const toggleAriaLabel = !enabled
    ? 'Live refresh: off'
    : isPausedHidden
      ? 'Live refresh: on, paused while hidden'
      : `Live refresh: on, every ${intervalMs / 1_000} seconds`

  const tooltipLabel = !enabled
    ? 'Live mode: Off'
    : isPausedHidden
      ? 'Live mode: Paused while hidden'
      : `Live mode: On (every ${shortInterval})`

  const tooltipDescription = !enabled
    ? lastSyncedAt !== null
      ? `${syncAge} · Turn on to auto-refresh Specs and Beads`
      : 'Turn on to auto-refresh Specs and Beads'
    : isPausedHidden
      ? `${syncAge} · Resumes automatically when visible`
      : syncAge

  const statusText = !enabled
    ? 'Off'
    : isPausedHidden
      ? 'Paused while hidden'
      : isSyncing
        ? 'Syncing…'
        : `Active · ${shortInterval}`

  const handleMenuOpenChange = (open: boolean) => {
    setMenuOpen(open)
    if (open) {
      setNow(Date.now())
      setFocusedInterval(intervalMs)
    }
  }

  const handleOptionKeyDown = (event: KeyboardEvent) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-live-option]') ?? [])]
    if (items.length === 0) return
    const index = items.indexOf(event.target as HTMLElement)
    const targetIndex = {
      ArrowDown: index + 1,
      ArrowRight: index + 1,
      ArrowUp: index === -1 ? items.length - 1 : index - 1,
      ArrowLeft: index === -1 ? items.length - 1 : index - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (targetIndex === undefined) return
    event.preventDefault()
    items[(targetIndex + items.length) % items.length].focus()
  }

  const selectInterval = (ms: LiveModeIntervalMs) => {
    setIntervalMs(ms)
    setMenuOpen(false)
  }

  const tabStopInterval = focusedInterval ?? intervalMs

  return (
    <div
      data-tour="live-mode-toggle"
      role="group"
      aria-label="Live refresh controls"
      className={cn(
        'inline-flex h-7 flex-shrink-0 items-center rounded-md border transition-colors',
        enabled
          ? 'border-(--color-accent) bg-(--color-accent)/10'
          : 'border-(--color-border-strong) bg-(--color-surface)',
      )}
    >
      <Tooltip label={tooltipLabel} description={tooltipDescription}>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={enabled}
          aria-label={toggleAriaLabel}
          onClick={toggle}
          onMouseEnter={() => setNow(Date.now())}
          onFocus={() => setNow(Date.now())}
          className={cn(
            'h-full rounded-l-md rounded-r-none border-0 px-2 gap-1.5 whitespace-nowrap focus-visible:ring-inset',
            enabled
              ? 'text-(--color-fg) hover:bg-(--color-accent)/15'
              : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
          )}
        >
          <span
            aria-hidden
            data-live-dot
            className="relative inline-flex h-2.5 w-2.5 flex-shrink-0 items-center justify-center"
          >
            {isSyncing && (
              <span
                data-live-pulse
                className="absolute inset-0 rounded-full bg-(--color-accent)/40 motion-safe:animate-pulse"
              />
            )}
            <span
              className={cn(
                'relative h-2 w-2 rounded-full transition-colors',
                enabled && !isPausedHidden && 'bg-(--color-accent)',
                enabled && isPausedHidden && 'border-2 border-(--color-accent) bg-transparent',
                !enabled && 'border-[1.5px] border-(--color-fg-muted) bg-transparent',
              )}
            />
          </span>
          <span className="text-xs font-medium leading-none">Live</span>
        </Button>
      </Tooltip>

      <span
        aria-hidden
        className={cn(
          'h-4 w-px flex-shrink-0',
          enabled ? 'bg-(--color-accent)/35' : 'bg-(--color-border-strong)',
        )}
      />

      <Popover.Root open={menuOpen} onOpenChange={handleMenuOpenChange}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            size="xs"
            aria-label={`Live refresh interval: ${shortInterval}`}
            className={cn(
              'h-full rounded-l-none rounded-r-md border-0 px-1.5 gap-0.5 whitespace-nowrap tabular-nums focus-visible:ring-inset',
              enabled
                ? 'text-(--color-fg) hover:bg-(--color-accent)/15'
                : 'text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
            )}
          >
            {enabled && <span className="text-xs font-medium leading-none">{shortInterval}</span>}
            <Icon
              name="ChevronDown"
              size="sm"
              className={cn('transition-transform motion-reduce:transition-none', menuOpen && 'rotate-180')}
            />
          </Button>
        </Popover.Trigger>

        {menuOpen && (
          <Popover.Content
            align="end"
            collisionPadding={8}
            aria-label="Live refresh interval"
            className="w-56 max-w-[calc(100vw-1rem)] p-2"
          >
            <div className="mb-1.5 border-b border-(--color-border) px-1.5 pb-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-(--color-fg)">Live refresh</span>
                <span className="text-xs font-medium text-(--color-fg-muted) tabular-nums">
                  {statusText}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-(--color-fg-muted) tabular-nums">{syncAge}</p>
            </div>

            <div
              ref={listRef}
              role="radiogroup"
              aria-label="Refresh interval"
              className="flex flex-col gap-0.5"
            >
              {LIVE_MODE_INTERVALS.map((ms) => {
                const isSelected = intervalMs === ms
                return (
                  <Button
                    key={ms}
                    data-live-option
                    variant="ghost"
                    size="xs"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={ms === tabStopInterval ? 0 : -1}
                    onFocus={() => setFocusedInterval(ms)}
                    onKeyDown={handleOptionKeyDown}
                    onClick={() => selectInterval(ms)}
                    className={cn(
                      'h-auto min-h-7 w-full justify-between gap-2 rounded px-2 py-1 text-left font-normal focus-visible:ring-inset',
                      isSelected
                        ? 'bg-(--color-accent)/10 font-medium text-(--color-fg)'
                        : 'text-(--color-fg) hover:bg-(--color-surface-hi)',
                    )}
                  >
                    <span>{formatCadenceLong(ms)}</span>
                    <span className="flex items-center gap-1.5">
                      <span className="text-xs text-(--color-fg-muted) tabular-nums">
                        {formatCadenceShort(ms)}
                      </span>
                      <span className="inline-flex h-3.5 w-3.5 items-center justify-center">
                        {isSelected && <Icon name="Check" size="sm" className="text-(--color-accent)" />}
                      </span>
                    </span>
                  </Button>
                )
              })}
            </div>
          </Popover.Content>
        )}
      </Popover.Root>
    </div>
  )
}
