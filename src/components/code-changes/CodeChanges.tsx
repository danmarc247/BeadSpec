import type { TraceSubject } from '../../bindings'
import { ChangeList } from './ChangeList'

/** Commits and pull requests of an issue or an OpenSpec change. Mount it with a key per subject. */
export function CodeChanges({ project, subject }: { project: string; subject: TraceSubject }) {
  return (
    <div data-tour="code-changes" className="@container h-full overflow-y-auto">
      <ChangeList project={project} subject={subject} onOpenCommit={() => {}} onOpenPull={() => {}} />
    </div>
  )
}
