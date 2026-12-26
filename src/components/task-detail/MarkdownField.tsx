import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { isWebCompanionBrowser } from '../../lib/ipcTransport'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { applyTextareaValue, formatSelection, toTextareaValue, type MarkdownFormat, type TextEdit } from './markdownEdits'
import { TaskPickerModal } from './TaskPickerModal'

const FORMATS: Array<{ format: MarkdownFormat; label: string; icon: IconName }> = [
  { format: 'heading', label: 'Heading', icon: 'Heading' },
  { format: 'checklist', label: 'Checklist', icon: 'ListChecks' },
  { format: 'quote', label: 'Quote', icon: 'Quote' },
  { format: 'code', label: 'Code block', icon: 'Code' },
]

/** Keeps the caret in the text area when a button is clicked. Some webviews would otherwise report a blur and save. */
export const keepFocus = (event: MouseEvent) => event.preventDefault()

interface MarkdownFieldProps {
  id?: string
  label: string
  value: string
  onChange: (value: string) => void
  project: string
  placeholder: string
  focusOnOpen?: boolean
  onKeyDown?: (event: KeyboardEvent) => void
  onOpenImpact?: (symbol: string) => void
  /** Buttons after "Preview". */
  children?: ReactNode
}

/** A text area for markdown source, with buttons for the common marks, links to issues and a preview. */
export function MarkdownField({ id, label, value, onChange, project, placeholder, focusOnOpen = false, onKeyDown, onOpenImpact, children }: MarkdownFieldProps) {
  const [preview, setPreview] = useState(false)
  const [pickingIssue, setPickingIssue] = useState(false)
  const [pickedIssue, setPickedIssue] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const previewButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (focusOnOpen) field.current?.focus()
  }, [focusOnOpen])

  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value, preview])

  // The picker traps focus while it is open, so its result is inserted after it has closed.
  // An empty result means that it was cancelled: only return to the text.
  useEffect(() => {
    if (pickingIssue || pickedIssue === null || !field.current) return
    const { selectionStart, selectionEnd } = field.current
    if (pickedIssue) replaceRange(field.current, { start: selectionStart, end: selectionEnd, text: pickedIssue })
    else field.current.focus()
    setPickedIssue(null)
  }, [pickingIssue, pickedIssue])

  const togglePreview = () => {
    // Move focus first: the text area is about to be removed.
    previewButton.current?.focus()
    setPreview(!preview)
    if (preview) requestAnimationFrame(() => field.current?.focus())
  }

  const applyFormat = (format: MarkdownFormat) => {
    const el = field.current
    if (el) replaceRange(el, formatSelection(el.value, el.selectionStart, el.selectionEnd, format))
  }

  return (
    // While the picker is open, the text is still being edited.
    <div onBlur={event => { if (pickingIssue) event.stopPropagation() }}>
      <div className="flex flex-wrap items-center gap-1 rounded-t-lg border border-(--color-border-strong) bg-(--color-surface) px-1.5 py-1">
        {FORMATS.map(({ format, label, icon }) => (
          <IconButton key={format} type="button" label={label} disabled={preview} onMouseDown={keepFocus} onClick={() => applyFormat(format)} className={TOOL_CLASS}>
            <Icon name={icon} size="sm" />
          </IconButton>
        ))}
        {!isWebCompanionBrowser() && (
          <IconButton type="button" label="Link an issue" disabled={preview} onMouseDown={keepFocus} onClick={() => setPickingIssue(true)} className={TOOL_CLASS}>
            <Icon name="Link" size="sm" />
          </IconButton>
        )}
        <Button ref={previewButton} variant="ghost" size="xs" aria-pressed={preview} onMouseDown={keepFocus} onClick={togglePreview} onKeyDown={onKeyDown} className="ml-auto">
          Preview
        </Button>
        {children}
      </div>

      {preview ? (
        <div tabIndex={-1} className="min-h-24 rounded-b-lg border border-t-0 border-(--color-border-strong) p-3 outline-none">
          {value.trim() ? <MarkdownView source={value} project={project} onOpenImpact={onOpenImpact} /> : <p className="text-sm text-(--color-fg-muted)">Nothing to preview</p>}
        </div>
      ) : (
        <textarea
          ref={field}
          id={id}
          aria-label={label}
          value={toTextareaValue(value)}
          onChange={event => onChange(applyTextareaValue(value, event.target.value))}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="block max-h-[60vh] min-h-24 w-full resize-none overflow-y-auto rounded-b-lg border border-t-0 border-(--color-border-control) bg-(--color-bg) p-3 font-mono text-sm leading-relaxed text-(--color-fg) placeholder:text-(--color-fg-subtle)"
        />
      )}

      {pickingIssue && (
        <TaskPickerModal
          onClose={() => {
            setPickedIssue('')
            setPickingIssue(false)
          }}
          onSelect={issue => {
            setPickedIssue(`[${issue.id}: ${issue.title}]`)
            setPickingIssue(false)
          }}
        />
      )}
    </div>
  )
}

const TOOL_CLASS = 'inline-flex h-7 w-7 items-center justify-center rounded-md text-(--color-fg-muted) hover:bg-(--color-surface-hi) hover:text-(--color-fg) disabled:opacity-40'

/** Replaces text as if it had been typed, so that the browser's undo keeps working. */
function replaceRange(field: HTMLTextAreaElement, { start, end, text }: TextEdit) {
  field.focus()
  field.setSelectionRange(start, end)
  if (document.execCommand?.('insertText', false, text)) return
  field.setRangeText(text, start, end, 'end')
  field.dispatchEvent(new Event('input', { bubbles: true }))
}
