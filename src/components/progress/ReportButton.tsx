import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { formatProgressReport, type ReportFormat, type ReportInput } from '../../lib/progress/report'

interface ReportButtonProps {
  input: ReportInput
}

export function ReportButton({ input }: ReportButtonProps) {
  const [copiedFormat, setCopiedFormat] = useState<ReportFormat | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [fallbackText, setFallbackText] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  useEffect(() => {
    if (fallbackText !== null) {
      window.setTimeout(() => {
        textareaRef.current?.focus()
        textareaRef.current?.select()
      }, 20)
    }
  }, [fallbackText])

  const copyReport = useCallback(
    async (format: ReportFormat) => {
      setMenuOpen(false)
      const text = formatProgressReport(input, format)
      try {
        if (!navigator.clipboard?.writeText) {
          throw new Error('Clipboard unavailable')
        }
        await navigator.clipboard.writeText(text)
        setCopiedFormat(format)
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopiedFormat(null), 2400)
      } catch {
        setFallbackText(text)
      }
    },
    [input],
  )

  return (
    <div className="flex items-center gap-1.5 progress-print-hide" data-tour="progress-report">
      <div className="inline-flex items-center">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void copyReport('plain')}
          leadingIcon={
            copiedFormat ? (
              <Icon name="Check" size="sm" className="text-(--color-success-fg)" />
            ) : (
              <Icon name="Copy" size="sm" />
            )
          }
          className="rounded-r-none border-r-0"
        >
          {copiedFormat ? 'Copied' : 'Copy status report'}
        </Button>

        <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Popover.Trigger asChild>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Choose report format"
              className="rounded-l-none px-1.5"
            >
              <Icon name="ChevronDown" size="sm" />
            </Button>
          </Popover.Trigger>
          <Popover.Content align="end" className="w-44 p-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void copyReport('plain')}
              className="h-auto w-full justify-between px-2.5 py-1.5 text-left text-xs text-(--color-fg)"
            >
              <span>Plain text</span>
              <span className="text-2xs text-(--color-fg-subtle)">Chat</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void copyReport('markdown')}
              className="h-auto w-full justify-between px-2.5 py-1.5 text-left text-xs text-(--color-fg)"
            >
              <span>Markdown</span>
              <span className="text-2xs text-(--color-fg-subtle)">Docs</span>
            </Button>
          </Popover.Content>
        </Popover.Root>
      </div>

      <Button
        variant="ghost"
        size="sm"
        onClick={() => window.print()}
        leadingIcon={<Icon name="Printer" size="sm" />}
      >
        Print
      </Button>

      <Dialog.Root open={fallbackText !== null} onOpenChange={(open) => { if (!open) setFallbackText(null) }}>
        <Dialog.Content size="form">
          <Dialog.Header>Copy status report</Dialog.Header>
          <Dialog.Body>
            <p className="text-xs text-(--color-fg-muted)">
              Clipboard access is unavailable. Press Ctrl+C or Cmd+C to copy the selected report.
            </p>
            <textarea
              ref={textareaRef}
              readOnly
              value={fallbackText ?? ''}
              rows={14}
              aria-label="Status report text"
              className="mt-3 w-full rounded-md border border-(--color-border-control) bg-(--color-surface) p-2.5 font-mono text-xs text-(--color-fg)"
            />
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="secondary" size="sm" onClick={() => setFallbackText(null)}>
              Close
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  )
}
