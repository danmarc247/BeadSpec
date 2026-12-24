import { useMemo } from 'react'
import type { Task } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useTasksValue } from '../../hooks/useTasks'
import { Button } from '../ui/Button'

/** Words with dots and hyphens inside them. Which of them are ids is decided by the issues of the project. */
const WORD = /[\p{L}\p{N}_]+(?:[.-]+[\p{L}\p{N}_]+)*/gu

const idsByList = new WeakMap<Task[], ReadonlySet<string>>()

/** Built once per loaded list, however many texts ask for it. */
function idsOf(tasks: Task[]): ReadonlySet<string> {
  let ids = idsByList.get(tasks)
  if (!ids) idsByList.set(tasks, ids = new Set(tasks.map(task => task.id)))
  return ids
}

/** Text in which every id of an issue of the project opens that issue in its own tab. */
export function TextWithIssues({ children: text }: { children: string }) {
  const ids = useTasksValue(idsOf)
  return useMemo(() => {
    const parts: React.ReactNode[] = []
    let end = 0
    for (const { 0: id, index } of text.matchAll(WORD)) {
      if (!ids.has(id)) continue
      parts.push(text.slice(end, index), <IssueChip key={index} id={id} />)
      end = index + id.length
    }
    return <>{parts}{text.slice(end)}</>
  }, [text, ids])
}

function IssueChip({ id }: { id: string }) {
  const { openTask } = useOpenTask()

  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={(e) => {
        e.stopPropagation()
        openTask(id, { pin: true })
      }}
      title={`Open ${id}`}
      className="inline-flex h-auto items-center px-1.5 py-0.5 rounded-sm text-2xs font-mono
        bg-(--color-accent-subtle) text-(--color-accent-text) border border-(--color-accent-border)
        hover:bg-(--color-surface-active) hover:text-(--color-fg)
        transition-colors cursor-pointer mx-0.5 leading-4"
    >
      {id}
    </Button>
  )
}
