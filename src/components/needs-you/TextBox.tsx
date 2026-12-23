import { useId, type KeyboardEvent } from 'react'
import { formatCombo, isMac } from '../../lib/shortcuts'

interface Props {
  label: string
  value: string
  readOnly: boolean
  onChange: (text: string) => void
  /** Ctrl+Enter, or Command+Enter on a Mac. */
  onSend: () => void
  /** Name of the button that Ctrl+Enter stands for. */
  sends: string
}

/** A text that is kept until it has arrived. Enter starts a new line. */
export function TextBox({ label, value, readOnly, onChange, onSend, sends }: Props) {
  const id = useId()
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return
    event.preventDefault()
    onSend()
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-(--color-fg)">{label}</label>
      <textarea
        id={id} rows={3} value={value} readOnly={readOnly} aria-describedby={`${id}-hint`}
        onChange={event => onChange(event.target.value)} onKeyDown={onKeyDown}
        className="block max-h-60 min-h-16 w-full resize-y rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 py-1.5 text-sm text-(--color-fg)"
      />
      <p id={`${id}-hint`} className="mt-1 text-xs text-(--color-fg-muted)">{formatCombo('mod+enter', isMac())}: {sends}</p>
    </div>
  )
}
