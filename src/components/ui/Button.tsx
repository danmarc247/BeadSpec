import { forwardRef, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  loading?: boolean
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: [
    'border-transparent bg-(--color-accent) text-(--color-accent-fg)',
    'hover:bg-(--color-accent-hover) active:bg-(--color-accent-hover)',
    'disabled:border-(--color-border) disabled:bg-transparent disabled:text-(--color-fg-faint)',
  ].join(' '),
  secondary: [
    'border-(--color-border) bg-(--color-surface-hi) text-(--color-fg)',
    'hover:bg-(--color-surface-active) active:bg-(--color-surface-active) active:border-(--color-border-strong)',
    'aria-pressed:bg-(--color-accent-subtle) aria-pressed:border-(--color-accent-border) aria-pressed:text-(--color-fg)',
    'disabled:border-(--color-border) disabled:bg-transparent disabled:text-(--color-fg-faint)',
  ].join(' '),
  ghost: [
    'border-transparent bg-transparent text-(--color-fg-muted)',
    'hover:bg-(--color-surface-hi) hover:text-(--color-fg) active:bg-(--color-surface-active)',
    'aria-pressed:bg-(--color-surface-hi) aria-pressed:text-(--color-fg)',
    'disabled:border-transparent disabled:bg-transparent disabled:text-(--color-fg-faint)',
  ].join(' '),
  danger: [
    'border-transparent bg-(--color-danger-solid) text-(--color-accent-fg)',
    'hover:brightness-95 active:brightness-90',
    'disabled:border-(--color-border) disabled:bg-transparent disabled:text-(--color-fg-faint)',
  ].join(' '),
  link: [
    'border-transparent bg-transparent px-0 text-(--color-accent-text) underline-offset-4 hover:underline',
    'disabled:border-transparent disabled:text-(--color-fg-faint) disabled:no-underline',
  ].join(' '),
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-6 px-2 text-xs',
  sm: 'h-6 px-2 text-xs',
  md: 'h-(--control-h) px-2.5 text-sm',
  lg: 'h-[calc(var(--control-h)+0.25rem)] px-3.5 text-sm',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      leadingIcon,
      trailingIcon,
      loading = false,
      disabled,
      className,
      children,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isDisabled = disabled || loading

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        data-variant={variant}
        className={cn(
          'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap transition-colors duration-(--dur-1)',
          'disabled:cursor-default disabled:pointer-events-none',
          VARIANT_CLASSES[variant],
          variant !== 'link' && SIZE_CLASSES[size],
          className,
        )}
        {...props}
      >
        {loading ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" strokeWidth={1.5} /> : leadingIcon}
        {children}
        {!loading && trailingIcon}
      </button>
    )
  },
)

Button.displayName = 'Button'
