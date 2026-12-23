import { useEffect, useRef } from 'react'
import type { TraceSubject } from '../../bindings'
import { ChangeList } from './ChangeList'
import { DiffPage } from './DiffPage'
import { rowId, subjectKey, useOpenDiffs, type DiffTarget } from './openDiffs'

/** Commits and pull requests of an issue or an OpenSpec change. Mount it with a key per subject. */
export function CodeChanges({ project, subject }: { project: string; subject: TraceSubject }) {
  const key = subjectKey(project, subject)
  const diff = useOpenDiffs(state => state.open[key])
  const setDiff = useOpenDiffs(state => state.set)
  const root = useRef<HTMLDivElement>(null)
  /** Move the focus only after the user opened or closed a diff, not when the tab comes back. */
  const focusNext = useRef<string | null>(null)

  useEffect(() => {
    const selector = focusNext.current
    focusNext.current = null
    if (selector) root.current?.querySelector<HTMLElement>(selector)?.focus()
  }, [diff?.target])

  const open = (target: DiffTarget) => {
    focusNext.current = '[data-patch]'
    setDiff(key, { target })
  }

  return (
    <div ref={root} data-tour="code-changes" className="@container h-full">
      {diff ? (
        <DiffPage
          project={project} subject={subject} diff={diff}
          onSelect={path => setDiff(key, { ...diff, path })}
          onBack={() => {
            focusNext.current = `[data-change="${rowId(diff.target)}"]`
            setDiff(key, undefined)
          }}
        />
      ) : (
        <div className="h-full overflow-y-auto">
          <ChangeList
            project={project} subject={subject}
            onOpenCommit={commit => open({ kind: 'commit', commit })}
            onOpenPull={pull => open({ kind: 'pull', pull })}
          />
        </div>
      )}
    </div>
  )
}
