import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Icon } from './Icon'

export interface FieldProps {
  id: string
  label: string
  helper?: string
  error?: string
  children: ReactNode
  className?: string
}

export function Field({ id, label, helper, error, children, className }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-sm font-medium text-(--color-fg)">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 text-xs text-(--color-danger-fg)">
          <Icon name="CircleX" size="sm" className="shrink-0 text-(--color-danger)" />
          <span>{error}</span>
        </p>
      ) : (
        helper && (
          <p id={`${id}-helper`} className="text-xs text-(--color-fg-subtle)">
            {helper}
          </p>
        )
      )}
    </div>
  )
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ invalid = false, className, ...props }, ref) => (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(
        'h-(--control-h) w-full rounded-md border bg-(--color-bg) px-3 text-sm text-(--color-fg)',
        'placeholder:text-(--color-fg-subtle)',
        'focus-visible:outline-offset-[-1px]',
        'disabled:border-(--color-border) disabled:bg-(--color-surface) disabled:text-(--color-fg-faint) disabled:cursor-default',
        invalid
          ? 'border-(--color-danger)'
          : 'border-(--color-border-control) hover:border-(--color-fg-subtle)',
        className,
      )}
      {...props}
    />
  ),
)

TextInput.displayName = 'TextInput'
