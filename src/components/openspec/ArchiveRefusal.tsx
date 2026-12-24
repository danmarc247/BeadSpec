import type { CliProblem } from '../../bindings'
import { usePlanningFolder } from '../../hooks/usePlanningHome'
import { listChanges } from '../../ipc'
import { archiveReason } from '../../lib/openspec/archiveRefusal'
import { openChangePrompt } from '../../stores/changePrompt'
import { CommandAction } from '../cli/CommandAction'
import { Button } from '../ui/Button'
import { Notice } from './parts'

interface ArchiveRefusalProps {
  project: string
  change: string
  refusal: CliProblem
  onShow: (part: 'overview' | 'requirements') => void
  onClose: () => void
  onArchived: (name: string) => void
}

/** Says why OpenSpec refuses to archive a change and offers the next steps. */
export function ArchiveRefusal({ project, change, refusal, onShow, onClose, onArchived }: ArchiveRefusalProps) {
  const { text, show, force } = archiveReason(refusal)
  const folder = usePlanningFolder(project)
  /** The command says that it is done, but not in a fixed form what the folder is called now. */
  const follow = async () => {
    const names = (await listChanges(project)).filter(info => info.is_archived && info.slug === change).map(info => info.name)
    onArchived(names.sort().pop() ?? change)
  }
  return (
    <div className="space-y-4">
      <Notice tone="danger">
        <p className="font-medium">OpenSpec refuses to archive this change.</p>
        {text && <p className="mt-1">{text}</p>}
        <p className="mt-1 whitespace-pre-wrap text-(--color-fg-muted)">{refusal.message}</p>
        {!text && refusal.fix && <p className="mt-1 whitespace-pre-wrap text-(--color-fg-muted)">{refusal.fix}</p>}
        <p className="mt-1 text-(--color-fg-muted)">This was a test on a copy. Your files are unchanged.</p>
      </Notice>
      <div className="flex flex-wrap gap-2">
        {show && <Button size="sm" variant="primary" onClick={() => { onClose(); onShow(show.part) }}>{show.label}</Button>}
        <Button size="sm" onClick={() => { onClose(); openChangePrompt(project, change, { kind: 'archive', refusal: refusal.message }) }}>Prompt for an agent…</Button>
        {force && (
          <CommandAction
            variant="ghost" program="openspec" command="archive" place={{ projectPath: folder }}
            preset={{ args: { 'change-name': change }, flags: { yes: 'true', [force.flag]: 'true' } }}
            intro={<><p>{force.effect}</p><p className="mt-2">Unfinished tasks do not stop it. BeadSpec+ cannot undo it.</p></>}
            onDone={() => void follow()}
          >
            {force.label}
          </CommandAction>
        )}
      </div>
    </div>
  )
}
