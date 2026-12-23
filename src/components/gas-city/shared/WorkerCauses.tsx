import type { StuckWorker } from '../../../bindings'
import { workerCauses, type WorkerCause } from '../../../lib/gas-city/workerCauses'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { MarkdownView } from '../../markdown/MarkdownView'
import { CopyCommand } from './CopyCommand'
import { gcCommand } from './commands'

interface WorkerCausesProps {
  worker: StuckWorker
  cityPath: string
  /** The session to look at. Null when none is left. */
  session: string | null
}

/** Why a worker may not get on with its task, and what to do about each cause. */
export function WorkerCauses({ worker, cityPath, session }: WorkerCausesProps) {
  const isManager = useModuleSettingsStore(s => s.role === 'manager')
  const causes = workerCauses(worker)
  const isKnown = causes.some(cause => cause.isFound)
  return (
    <div className="space-y-3 text-sm">
      <p className="text-(--color-fg-muted)">
        {isKnown ? 'One cause shows in the data. The others are possible too.' : 'Gas City does not report a reason. These are possible causes, the most likely first.'}
      </p>
      <ol className="space-y-4">
        {causes.map(cause => (
          <li key={cause.id} className="min-w-0">
            <p className="font-medium">{cause.title} <span className="whitespace-nowrap text-xs font-normal text-(--color-fg-muted)">· {cause.isFound ? 'found in the data' : 'possible'}</span></p>
            {isManager ? <p className="mt-1">{cause.manager}</p> : (
              <>
                <MarkdownView source={cause.developer} project={null} className="mt-1" />
                <Steps cause={cause} cityPath={cityPath} session={session} />
              </>
            )}
          </li>
        ))}
      </ol>
      {isManager && (
        <details className="text-xs text-(--color-fg-muted)">
          <summary className="cursor-pointer">For a developer: what to check</summary>
          <div className="mt-2 space-y-4">
            {causes.map(cause => (
              <div key={cause.id}>
                <MarkdownView source={cause.developer} project={null} />
                <Steps cause={cause} cityPath={cityPath} session={session} />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function Steps({ cause, cityPath, session }: { cause: WorkerCause; cityPath: string; session: string | null }) {
  return cause.steps.map(({ label, text, gc, session: action }) => {
    const command = text ?? (gc ? gcCommand(cityPath, ...gc)
      : session ? gcCommand(cityPath, 'session', action ?? 'peek', session)
      // The next session has another ID.
      : gcCommand(cityPath, 'session', 'list'))
    return <CopyCommand key={label} className="mt-2" label={label} command={command} />
  })
}
