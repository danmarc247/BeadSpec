import { useId } from 'react'
import { Field, TextInput } from '../../ui/Field'

interface FieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  helper?: string
}

/** `secret` hides the value, which must then stay in the state of the form. */
export function ChatField({ label, value, onChange, helper, error, secret, isReadOnly }: FieldProps & { error?: string; secret?: boolean; isReadOnly?: boolean }) {
  const id = useId()
  return (
    <Field id={id} label={label} helper={helper} error={error}>
      <TextInput id={id} type={secret ? 'password' : 'text'} aria-describedby={error ? `${id}-error` : helper ? `${id}-helper` : undefined}
        value={value} onChange={event => onChange(event.target.value)} autoComplete="off" spellCheck={false} maxLength={512} readOnly={isReadOnly} invalid={!!error} />
    </Field>
  )
}

export function ChatSelect({ label, value, onChange, helper, options }: FieldProps & { options: readonly (string | { value: string; label: string })[] }) {
  const id = useId()
  return (
    <Field id={id} label={label} helper={helper}>
      <select
        id={id} aria-describedby={helper ? `${id}-helper` : undefined} value={value} onChange={event => onChange(event.target.value)}
        className="h-(--control-h) w-full min-w-0 rounded-md border border-(--color-border-control) bg-(--color-bg) px-2 text-sm text-(--color-fg)"
      >
        {options.map(option => {
          const { value, label } = typeof option === 'string' ? { value: option, label: option } : option
          return <option key={value} value={value}>{label}</option>
        })}
      </select>
    </Field>
  )
}
