import { forwardRef, useCallback, useEffect, useRef, useState, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '../../lib/cn'
import { noteOpener, returnFocus } from './returnFocus'

export type DialogSize = 'confirm' | 'form' | 'wide'

const SIZE_CLASSES: Record<DialogSize, string> = {
  confirm: 'max-w-sm',
  form: 'max-w-lg',
  wide: 'max-w-[45rem]',
}

const Root = DialogPrimitive.Root
const Trigger = DialogPrimitive.Trigger
const Portal = DialogPrimitive.Portal
const Title = DialogPrimitive.Title
const Description = DialogPrimitive.Description
const Close = DialogPrimitive.Close

interface DialogContentProps extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: DialogSize
}

const FocusReturningContent = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ onCloseAutoFocus, onPointerDownOutside, onFocusOutside, onEscapeKeyDown, ...props }, ref) => {
  // Read before the first field of the dialog takes the focus.
  const [opener] = useState(() => document.activeElement)
  const content = useRef<HTMLDivElement | null>(null)
  const closedOnPointerDown = useRef(false)
  const attach = useCallback((element: HTMLDivElement | null) => {
    if (element) {
      content.current = element
      noteOpener(element, opener)
    }
    if (typeof ref === 'function') return ref(element)
    if (ref) ref.current = element
  }, [opener, ref])

  // While a dialog is running its close animation (`data-state="closed"`), its
  // DismissableLayer stays mounted and defers pointer-down-outside until `click`.
  // If the user immediately clicks an opener (like Settings), that deferred
  // dismiss would otherwise close the freshly reopened dialog right after click.
  useEffect(() => {
    const capture = () => {
      closedOnPointerDown.current = content.current?.dataset.state === 'closed'
    }
    window.addEventListener('pointerdown', capture, true)
    return () => window.removeEventListener('pointerdown', capture, true)
  }, [])

  return (
    <DialogPrimitive.Content
      ref={attach}
      forceMount
      onPointerDownOutside={event => {
        const wasClosed = closedOnPointerDown.current || content.current?.dataset.state === 'closed'
        closedOnPointerDown.current = false
        if (wasClosed) {
          event.preventDefault()
          return
        }
        onPointerDownOutside?.(event)
      }}
      onFocusOutside={event => {
        if (content.current?.dataset.state === 'closed') {
          event.preventDefault()
          return
        }
        onFocusOutside?.(event)
      }}
      onEscapeKeyDown={event => {
        if (content.current?.dataset.state === 'closed') {
          event.preventDefault()
          return
        }
        onEscapeKeyDown?.(event)
      }}
      onCloseAutoFocus={event => {
        onCloseAutoFocus?.(event)
        if (!event.defaultPrevented) returnFocus(event, content.current)
      }}
      {...props}
    />
  )
})
FocusReturningContent.displayName = 'Dialog.FocusReturningContent'

/** A dialog. When it closes, the focus goes back to where it was. */
const Content = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, size = 'form', children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className="fixed inset-0 z-50 bg-(--color-scrim) data-[state=closed]:pointer-events-none"
    />
    <FocusReturningContent
      ref={ref}
      className={cn(
        'fixed left-1/2 top-[var(--dialog-center,50%)] z-[51] flex max-h-[var(--dialog-height,85dvh)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden',
        SIZE_CLASSES[size],
        'raised rounded-xl border border-transparent bg-(--color-surface-raised) text-(--color-fg) shadow-(--shadow-dialog)',
        'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-98',
        'data-[state=closed]:pointer-events-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-98',
        'duration-(--dur-3) motion-reduce:animate-none motion-reduce:transition-none',
        className,
      )}
      {...props}
    >
      {children}
    </FocusReturningContent>
  </DialogPrimitive.Portal>
))
Content.displayName = 'Dialog.Content'

function Header({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <DialogPrimitive.Title asChild>
      <div
        className={cn('shrink-0 border-b border-(--color-border) px-5 py-4 text-lg font-semibold text-(--color-fg)', className)}
        {...props}
      />
    </DialogPrimitive.Title>
  )
}

function Body({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <DialogPrimitive.Description asChild>
      <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm text-(--color-fg-muted)', className)} {...props} />
    </DialogPrimitive.Description>
  )
}

function Footer({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-end gap-2 border-t border-(--color-border) px-5 py-3.5',
        className,
      )}
      {...props}
    />
  )
}

export const Dialog = {
  Root,
  Trigger,
  Portal,
  Title,
  Description,
  Content,
  /** Without the frame, for a dialog that brings its own. */
  BareContent: FocusReturningContent,
  Header,
  Body,
  Footer,
  Close,
}
