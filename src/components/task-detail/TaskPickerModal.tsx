import { useState, type KeyboardEvent } from 'react'
import type { SearchResult } from '../../bindings'
import { useIssueSearch } from '../../hooks/useIssueSearch'
import { useActiveProject } from '../../hooks/useProject'
import { errorMessage } from '../../lib/errorMessage'
import { Dialog } from '../ui/Dialog'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

type Task = Pick<SearchResult, 'id' | 'title' | 'status'>

interface Props {
  title?: string
  /** An issue that cannot be chosen. */
  not?: string
  onSelect: (task: Task) => void
  onClose: () => void
}

export function TaskPickerModal({ title = 'Select a task', not, onSelect, onClose }: Props) {
  const [query, setQuery] = useState('')
  const { results, searching, error } = useIssueSearch(useActiveProject(), query)
  const choices = results.filter(({ id }) => id !== not)

  const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const stops = [...event.currentTarget.closest('[data-stops]')!.querySelectorAll<HTMLElement>('[data-stop]')]
    stops[(stops.indexOf(document.activeElement as HTMLElement) + step + stops.length) % stops.length]?.focus()
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Content className="max-w-96 p-0">
        <Dialog.Header className={title === 'Select a task' ? 'sr-only' : undefined}>{title}</Dialog.Header>
        <Dialog.Body className="p-0" data-stops>
          <div className="flex items-center px-4 border-b border-(--color-border)">
          <Icon name="Link2" size="sm" className="text-(--color-fg-subtle) mr-2" />
          <input
            data-stop
            onKeyDown={moveFocus}
            aria-label="Search tasks to reference"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search tasks to reference…"
            className="min-w-0 flex-1 py-3 bg-transparent text-sm text-(--color-fg) placeholder:text-(--color-fg-subtle) outline-none"
          />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {!query && <div className="px-4 py-6 text-center text-sm text-(--color-fg-subtle)">Type to search tasks</div>}
            {error ? <p role="alert" className="px-4 py-6 text-center text-sm text-(--color-danger-fg)">{errorMessage(error)}</p>
              : query.trim() && !searching && choices.length === 0 && <p role="status" className="px-4 py-6 text-center text-sm text-(--color-fg-subtle)">No task matches</p>}
            {choices.map(t => (
              <Button
                key={t.id}
                data-stop
                onKeyDown={moveFocus}
                variant="ghost"
                size="sm"
                onClick={() => onSelect(t)}
                className="h-auto min-h-11 w-full justify-start text-left px-4 py-2.5 hover:bg-(--color-surface-hi) gap-3 rounded-none border-0"
              >
                <span className="text-xs font-mono text-(--color-fg-subtle) flex-shrink-0">{t.id}</span>
                <span className="text-sm text-(--color-fg) flex-1 truncate">{t.title}</span>
              </Button>
            ))}
          </div>
        </Dialog.Body>
      </Dialog.Content>
    </Dialog.Root>
  )
}
