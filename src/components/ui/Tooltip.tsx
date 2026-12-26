import {
  cloneElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { useSettings } from '../../contexts/SettingsContext'
import { TooltipConfigContext } from './tooltipConfig'

/** Matches the exit animation duration so closed tooltips unmount their Radix fibers cleanly. */
const UNMOUNT_AFTER_CLOSE_MS = 200

export const TooltipProvider = TooltipPrimitive.Provider

export function AppTooltipProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings()
  const { enabled, delayMs } = settings.tooltips
  const config = useMemo(() => ({ enabled, delayMs }), [enabled, delayMs])
  return (
    <TooltipConfigContext.Provider value={config}>
      <TooltipPrimitive.Provider delayDuration={delayMs}>
        {children}
      </TooltipPrimitive.Provider>
    </TooltipConfigContext.Provider>
  )
}

interface TooltipProps {
  label: string
  shortcut?: string
  description?: string
  children: ReactNode
}

interface AnchorRect {
  left: number
  top: number
  width: number
  height: number
}

interface TriggerElementProps {
  onPointerEnter?: (event: PointerEvent<HTMLElement>) => void
  onPointerLeave?: (event: PointerEvent<HTMLElement>) => void
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void
  onFocus?: (event: FocusEvent<HTMLElement>) => void
  onBlur?: (event: FocusEvent<HTMLElement>) => void
  'aria-describedby'?: string
}

function measureAnchor(element: HTMLElement): AnchorRect {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

function LazyTooltipPopup({
  open,
  onOpenChange,
  rect,
  tooltipId,
  label,
  shortcut,
  description,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  rect: AnchorRect
  tooltipId: string
  label: string
  shortcut?: string
  description?: string
}) {
  return (
    <TooltipPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <TooltipPrimitive.Trigger asChild>
        <span
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            pointerEvents: 'none',
          }}
        />
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          id={tooltipId}
          forceMount
          side="bottom"
          sideOffset={6}
          className="z-[9999] max-w-xs rounded-sm bg-(--color-fg) px-2 py-1 text-(--color-bg) shadow-(--shadow-popover) data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-(--dur-1) motion-reduce:animate-none motion-reduce:transition-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium">{label}</span>
            {shortcut && (
              <kbd className="ml-auto rounded-sm border border-current/35 px-1 font-mono text-2xs leading-4">
                {shortcut}
              </kbd>
            )}
          </div>
          {description && (
            <div className="mt-0.5 text-2xs opacity-85">{description}</div>
          )}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

/**
 * Mounts Radix TooltipPrimitive.Root/Portal/Content lazily on first pointer hover or keyboard focus
 * while keeping the trigger element at a stable fiber position (no remount or focus loss).
 */
export function Tooltip({ label, shortcut, description, children }: TooltipProps) {
  const { enabled, delayMs } = useContext(TooltipConfigContext)
  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState<AnchorRect | null>(null)
  const delayTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pointerDownRef = useRef(false)
  const tooltipId = useId()

  const clearTimers = useCallback(() => {
    if (delayTimerRef.current !== undefined) {
      clearTimeout(delayTimerRef.current)
      delayTimerRef.current = undefined
    }
    if (unmountTimerRef.current !== undefined) {
      clearTimeout(unmountTimerRef.current)
      unmountTimerRef.current = undefined
    }
  }, [])

  const close = useCallback(() => {
    clearTimers()
    setOpen(false)
    unmountTimerRef.current = setTimeout(() => {
      unmountTimerRef.current = undefined
      setMounted(false)
    }, UNMOUNT_AFTER_CLOSE_MS)
  }, [clearTimers])

  useEffect(() => clearTimers, [clearTimers])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, close])

  if (!enabled) return <>{children}</>

  if (!isValidElement<TriggerElementProps>(children)) {
    return (
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            forceMount
            side="bottom"
            sideOffset={6}
            className="z-[9999] max-w-xs rounded-sm bg-(--color-fg) px-2 py-1 text-(--color-bg) shadow-(--shadow-popover) data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-(--dur-1) motion-reduce:animate-none motion-reduce:transition-none"
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium">{label}</span>
              {shortcut && (
                <kbd className="ml-auto rounded-sm border border-current/35 px-1 font-mono text-2xs leading-4">
                  {shortcut}
                </kbd>
              )}
            </div>
            {description && <div className="mt-0.5 text-2xs opacity-85">{description}</div>}
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    )
  }

  const child = children as ReactElement<TriggerElementProps>
  const existingDescribedBy = child.props['aria-describedby']
  const describedBy = open
    ? [existingDescribedBy, tooltipId].filter(Boolean).join(' ')
    : existingDescribedBy

  const trigger = cloneElement(child, {
    'aria-describedby': describedBy,
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      child.props.onPointerEnter?.(event)
      if (event.pointerType === 'touch') return
      const target = event.currentTarget
      clearTimers()
      const show = () => {
        setRect(measureAnchor(target))
        setMounted(true)
        setOpen(true)
      }
      if (delayMs <= 0) show()
      else delayTimerRef.current = setTimeout(show, delayMs)
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      child.props.onPointerLeave?.(event)
      pointerDownRef.current = false
      if (mounted || delayTimerRef.current !== undefined) close()
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      child.props.onPointerDown?.(event)
      pointerDownRef.current = true
      if (mounted || delayTimerRef.current !== undefined) close()
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      child.props.onFocus?.(event)
      if (pointerDownRef.current) {
        pointerDownRef.current = false
        return
      }
      clearTimers()
      setRect(measureAnchor(event.currentTarget))
      setMounted(true)
      setOpen(true)
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      child.props.onBlur?.(event)
      if (mounted || delayTimerRef.current !== undefined) close()
    },
  })

  return (
    <>
      {trigger}
      {mounted && rect && (
        <LazyTooltipPopup
          open={open}
          onOpenChange={next => { if (!next) close() }}
          rect={rect}
          tooltipId={tooltipId}
          label={label}
          shortcut={shortcut}
          description={description}
        />
      )}
    </>
  )
}
