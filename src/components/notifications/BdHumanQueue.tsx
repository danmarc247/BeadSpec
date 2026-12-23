import { useState, useRef, useEffect, useCallback, type KeyboardEvent } from 'react'
import { useHumanQueue, type HumanQueue, type HumanQueueItem, type HumanQueueOutcome } from '../../hooks/useHumanQueue'
import { useActiveProject } from '../../hooks/useProject'
import { useAppState } from '../../contexts/HashStateContext'
import { MarkdownView } from '../markdown/MarkdownView'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { useToast } from '../ui/useToast'

// ─── Chip ────────────────────────────────────────────────────────────────────

export function BdHumanQueueChip() {
  const queue = useHumanQueue()
  const { items } = queue
  const [open, setOpen] = useState(false)

  if (items.length === 0) return null

  return (
    <div className="flex-shrink-0" aria-live="polite" aria-label={`${items.length} issues awaiting human review`}>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="h-auto rounded-full border-(--color-warning) px-2.5 py-1 text-(--color-fg)"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-(--color-warning)" />
            {items.length} {items.length === 1 ? 'decision' : 'decisions'}
          </Button>
        </Popover.Trigger>
        {open && <BdHumanQueuePopover queue={queue} onClose={() => setOpen(false)} />}
      </Popover.Root>
    </div>
  )
}

// ─── Popover ─────────────────────────────────────────────────────────────────

interface PopoverProps {
  queue: HumanQueue
  onClose: () => void
}

function BdHumanQueuePopover({ queue, onClose }: PopoverProps) {
  const { setState } = useAppState()

  const handleViewIssue = useCallback((id: string) => {
    setState({ taskId: id.toLowerCase() })
    onClose()
  }, [setState, onClose])

  return (
    <Popover.Content align="end" aria-label="Decisions waiting for you" className="max-h-[min(36rem,80vh)] w-[26rem] max-w-[calc(100vw-2rem)] overflow-y-auto">
      <div className="sticky top-0 z-10 border-b border-(--color-border) bg-(--color-surface) px-4 py-3">
        <h2 className="text-sm font-semibold text-(--color-fg)">Decisions waiting for you</h2>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">Answering adds your answer as a comment and closes the issue.</p>
        {queue.stale && <p role="status" className="mt-1 text-xs text-(--color-danger)">This list could not be refreshed and may be out of date.</p>}
      </div>
      <ul className="divide-y divide-(--color-border)">
        {queue.items.map(item => (
          <HumanQueueItemRow key={item.id} item={item} queue={queue} onViewIssue={() => handleViewIssue(item.id)} />
        ))}
      </ul>
    </Popover.Content>
  )
}

// ─── Item Row ─────────────────────────────────────────────────────────────────

interface ItemRowProps {
  item: HumanQueueItem
  queue: HumanQueue
  onViewIssue: () => void
}

function HumanQueueItemRow({ item, queue, onViewIssue }: ItemRowProps) {
  const project = useActiveProject()
  const { toast } = useToast()
  // Text from an earlier visit is shown again right away.
  const [mode, setMode] = useState<'idle' | 'answering' | 'dismissing'>(item.draft ? 'answering' : 'idle')
  const field = useRef<HTMLTextAreaElement>(null)
  const keepOpen = useRef<HTMLButtonElement>(null)
  const asked = useRef(false)
  const onScreen = useRef(true)

  useEffect(() => {
    onScreen.current = true
    return () => { onScreen.current = false }
  }, [])

  useEffect(() => {
    if (!asked.current) return
    if (mode === 'answering') field.current?.focus()
    if (mode === 'dismissing') keepOpen.current?.focus()
  }, [mode])

  const show = (next: typeof mode) => {
    asked.current = true
    setMode(next)
  }

  const send = async () => {
    if (!item.draft.trim()) return
    report(await queue.answer(item.id), `Answer sent. ${item.id} is closed.`, `Your answer to ${item.id} was not sent`, ' Your text is kept in the list.')
  }

  const dismiss = async () => {
    report(await queue.dismiss(item.id), `${item.id} is closed without an answer.`, `${item.id} was not closed`)
  }

  /** The row shows an error itself, but the list may have been closed while bd was running. */
  const report = (outcome: HumanQueueOutcome, success: string, failure: string, hint = '') => {
    if (outcome === 'done') toast(success)
    else if (outcome !== 'busy' && !onScreen.current) toast(`${failure}: ${outcome.error}.${hint}`, { duration: 10_000 })
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send()
    }
  }

  const viewIssue = (
    <Button variant="ghost" size="xs" onClick={onViewIssue} className="ml-auto" trailingIcon={<Icon name="ArrowRight" size="sm" />}>
      View issue
    </Button>
  )

  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <h3 className="text-sm font-semibold text-(--color-fg)">{item.title}</h3>

      {!item.gone && item.description && (
        <div className="max-h-48 overflow-y-auto">
          <MarkdownView source={item.description} project={project} />
        </div>
      )}

      {item.error && !item.gone && (
        <p role="alert" className="rounded-md border border-(--color-danger) px-2.5 py-1.5 text-xs text-(--color-fg)">
          {item.error.action === 'answer'
            ? `Your answer was not sent: ${item.error.message}. Your text is still here.`
            : `The issue was not closed: ${item.error.message}.`}
        </p>
      )}

      {item.gone ? (
        <>
          <p role="status" className="text-xs text-(--color-fg-muted)">
            This issue no longer waits for a decision: it was answered, closed or unflagged. Your unsent answer:
          </p>
          <p className="select-text whitespace-pre-wrap rounded-md border border-(--color-border) px-2.5 py-1.5 text-sm text-(--color-fg)">{item.draft}</p>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="xs" onClick={() => queue.setDraft(item.id, '')}>Discard my text</Button>
            {viewIssue}
          </div>
        </>
      ) : mode === 'answering' ? (
        <>
          <textarea
            ref={field}
            rows={3}
            aria-label={`Answer for ${item.title}`}
            value={item.draft}
            readOnly={item.running !== null}
            onChange={event => queue.setDraft(item.id, event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type your answer"
            className="w-full resize-y rounded-md border border-(--color-border-strong) bg-(--color-bg) px-2.5 py-1.5 text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle)"
          />
          <p className="text-xs text-(--color-fg-muted)">Enter sends, Shift+Enter starts a new line.</p>
          <div className="flex items-center gap-2">
            <Button variant="primary" size="xs" onClick={() => void send()} disabled={!item.draft.trim()} loading={item.running === 'answer'}>
              {item.error ? 'Try again' : 'Send and close issue'}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => show('idle')} disabled={item.running !== null}>Not now</Button>
          </div>
        </>
      ) : mode === 'dismissing' ? (
        <div role="group" aria-label="Close without answering" className="rounded-md border border-(--color-border-strong) p-2.5">
          <p className="text-sm text-(--color-fg)">
            Close {item.id} without an answer? Whoever asked will not get one.
            {item.draft && ' The answer you started will be deleted.'}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <Button variant="danger" size="xs" onClick={() => void dismiss()} loading={item.running === 'dismiss'}>Close issue</Button>
            <Button ref={keepOpen} variant="ghost" size="xs" onClick={() => show('idle')} disabled={item.running !== null}>Keep it open</Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="xs" onClick={() => show('answering')}>{item.draft ? 'Continue answer' : 'Answer'}</Button>
          <Button variant="ghost" size="xs" onClick={() => show('dismissing')}>Close without answering</Button>
          {viewIssue}
        </div>
      )}
    </li>
  )
}
