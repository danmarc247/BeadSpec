import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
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
  /** Lines at the start. The field grows with the text. */
  rows?: number
}

/** A text that is kept until it has arrived. Enter starts a new line. */
export function TextBox({ label, value, readOnly, onChange, onSend, sends, rows = 3 }: Props) {
  const id = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const { current } = field
    if (!current) return
    current.style.height = 'auto'
    // Its own height is without the border, which the box needs too.
    if (value) current.style.height = `${current.scrollHeight + current.offsetHeight - current.clientHeight}px`
  }, [value])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return
    event.preventDefault()
    onSend()
  }
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-(--color-fg)">{label}</label>
      <textarea
        ref={field} id={id} rows={rows} value={value} readOnly={readOnly} aria-describedby={`${id}-hint`}
        onChange={event => onChange(event.target.value)} onKeyDown={onKeyDown}
        className="block max-h-60 w-full resize-none rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 py-1.5 text-sm text-(--color-fg)"
      />
      <p id={`${id}-hint`} className="mt-1 text-xs text-(--color-fg-muted)">{formatCombo('mod+enter', isMac())}: {sends}</p>
    </div>
  )
}
