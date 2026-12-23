import { forwardRef, type ComponentPropsWithoutRef, type ElementRef, type HTMLAttributes } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '../../lib/cn'

export type DialogSize = 'confirm' | 'form' | 'wide'

const SIZE_CLASSES: Record<DialogSize, string> = {
  confirm: 'max-w-sm',
  form: 'max-w-lg',
  wide: 'max-w-[45rem]',
}

const Root = DialogPrimitive.Root
const Trigger = DialogPrimitive.Trigger
const Close = DialogPrimitive.Close

interface DialogContentProps extends ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  size?: DialogSize
}

const Content = forwardRef<
  ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, size = 'form', children, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className="fixed inset-0 z-50 bg-(--color-scrim)"
    />
    <DialogPrimitive.Content
      ref={ref}
      forceMount
      className={cn(
        'fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden',
        SIZE_CLASSES[size],
        'raised rounded-xl border border-transparent bg-(--color-surface-raised) text-(--color-fg) shadow-(--shadow-dialog)',
        'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-98',
        'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-98',
        'duration-(--dur-3) motion-reduce:animate-none motion-reduce:transition-none',
        className,
      )}
      {...props}
    >
      {children}
    </DialogPrimitive.Content>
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
  Content,
  Header,
  Body,
  Footer,
  Close,
}
