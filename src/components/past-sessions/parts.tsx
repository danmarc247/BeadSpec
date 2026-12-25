import { useQueryClient } from '@tanstack/react-query'
import type { CassError, CassStatus, SessionHit } from '../../bindings'
import { asCassError, useBuildIndex, useCassStatus } from '../../hooks/useSessionSearch'
import { formatDayOrTime, formatRelative } from '../../lib/format/date'
import { agentName, INDEX_COMMAND } from '../../lib/sessions/cass'
import { folderName, markedPieces } from '../../lib/sessions/references'
import { visibleText } from '../../lib/visibleText'
import { SetupCommand } from '../setup/SetupPage'
import { placeOf } from '../setup/place'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { GuideButton } from './GuideButton'

export { GuideButton }

export const whereOf = (project: string | null) => (project ? placeOf(project).where : 'on this computer')

/** An extract of a session with the match marked. The text comes from outside and stays text. */
export function Snippet({ text }: { text: string }) {
  return markedPieces(visibleText(text)).map(({ text: piece, isMatch }, index) => (isMatch
    ? <mark key={index} className="rounded-sm bg-(--color-accent-subtle) px-0.5 font-semibold text-(--color-fg)">{piece}</mark>
    : <span key={index}>{piece}</span>))
}

/** A result in a list: which session, when, and the words around the match. */
export function HitText({ hit, showProject }: { hit: SessionHit; showProject: boolean }) {
  return (
    <>
      <span className="line-clamp-1 max-w-full text-sm font-medium text-(--color-fg)">{hit.title ? visibleText(hit.title) : 'Session without a title'}</span>
      <span className="line-clamp-2 max-w-full text-sm text-(--color-fg-muted) [overflow-wrap:anywhere]"><Snippet text={hit.snippet} /></span>
      <span className="flex max-w-full flex-wrap gap-x-2 text-xs text-(--color-fg-subtle)">
        {hit.agent && <span>{visibleText(agentName(hit.agent))}</span>}
        {hit.created_at !== null && <span>{formatDayOrTime(hit.created_at)}</span>}
        {showProject && hit.workspace && <span>{visibleText(folderName(hit.workspace))}</span>}
      </span>
    </>
  )
}

const TITLES: Partial<Record<CassError['kind'], string>> = {
  no_index: 'CASS has not read any session yet',
  busy: 'CASS is busy',
  timeout: 'CASS took too long',
  unsupported: 'This version of CASS does not fit',
  maintenance: 'The index of CASS has to be repaired',
  query: 'This search cannot be used',
  not_found: 'The session is no longer there',
}

const TEXTS: Partial<Record<CassError['kind'], string>> = {
  busy: 'The index is being built or repaired. Try again when that is done.',
  timeout: 'The computer may be busy, or the index very large.',
  unsupported: 'BeadSpec+ was written for CASS 0.12. An older version may lack an option, and a newer one may answer differently.',
  maintenance: 'This is done with CASS in a terminal. The details have its advice.',
  not_found: 'It may have been deleted, or CASS removed it from its index.',
}

/** What went wrong, and the next step. */
export function CassProblem({ error, project, retry }: { error: unknown; project: string | null; retry?: () => void }) {
  const { kind, message, hint } = asCassError(error)
  if (kind === 'not_installed') return <NotInstalled project={project} />
  if (kind === 'no_index') return <NoIndex project={project} />
  return (
    <ErrorState
      title={TITLES[kind] ?? 'CASS could not be used'}
      description={TEXTS[kind] ?? (kind === 'query' ? visibleText(message) : undefined)}
      details={visibleText([message, hint].filter(Boolean).join('\n'))}
      retry={kind === 'query' ? undefined : retry}
    />
  )
}

export function NotInstalled({ project }: { project: string | null }) {
  return (
    <EmptyState
      icon={<Icon name="TextSearch" size="lg" />}
      title={`CASS was not found ${whereOf(project)}`}
      description="The search needs this program where the project is. The guide shows how to install it."
      action={<div className="flex flex-wrap gap-2"><GuideButton variant="primary" /><LookAgain project={project} /></div>}
    />
  )
}

export function LookAgain({ project }: { project: string | null }) {
  const client = useQueryClient()
  const { isFetching } = useCassStatus(project)
  return (
    <Button loading={isFetching} leadingIcon={<Icon name="RefreshCw" size="sm" />} onClick={() => void client.invalidateQueries({ queryKey: ['cass-status', project] })}>
      Look again
    </Button>
  )
}

function NoIndex({ project }: { project: string | null }) {
  return (
    <div className="max-w-xl px-(--gutter) py-6" data-tour="sessions-no-index">
      <h3 className="mb-3 text-sm font-medium text-(--color-fg)">CASS has not read any session yet</h3>
      <BuildIndex project={project} />
    </div>
  )
}

/** Says what building the index does before it starts. */
export function BuildIndex({ project }: { project: string | null }) {
  const { data } = useCassStatus(project)
  const { build, isBuilding, error } = useBuildIndex(project)
  if (isBuilding || data?.building_for != null) return <Building seconds={data?.building_for ?? null} />
  return (
    <div className="flex flex-col items-start gap-3 text-sm text-(--color-fg-muted)">
      <p>
        CASS reads the sessions of all supported coding agents {whereOf(project)}, from every project, and builds its index from them.
        With a long history, this can take many minutes and much memory. The sessions themselves are not changed.
      </p>
      <Button variant="primary" onClick={build}>Read all sessions</Button>
      <p>The same can be done outside BeadSpec+:</p>
      <SetupCommand command={INDEX_COMMAND} />
      {error && error.kind !== 'busy' && (
        <p role="alert" className="text-(--color-danger-fg) [overflow-wrap:anywhere]">
          The index was not built. {visibleText([error.message, error.hint].filter(Boolean).join(' '))}
        </p>
      )}
    </div>
  )
}

function Building({ seconds }: { seconds: number | null }) {
  const minutes = Math.floor((seconds ?? 0) / 60)
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-(--color-fg-muted)">
      <Icon name="Loader2" className="shrink-0 animate-spin motion-reduce:animate-none" />
      CASS is reading the sessions{minutes > 0 && `, for ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} now`}. You can continue to work meanwhile.
    </p>
  )
}

/** One line about the index above the results. Shows nothing while it is up to date. */
export function IndexNote({ project, status }: { project: string | null; status: CassStatus }) {
  const { build, isBuilding, error } = useBuildIndex(project)
  const line = 'flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-(--color-border) px-5 py-2 text-sm text-(--color-fg-muted)'
  if (isBuilding || status.building_for !== null) return <div className={line}><Building seconds={status.building_for} /></div>
  if (error && error.kind !== 'busy') {
    return (
      <div role="alert" className={line}>
        <span className="[overflow-wrap:anywhere]">The index was not updated. {visibleText(error.message)}</span>
        <Button size="sm" onClick={build}>Try again</Button>
      </div>
    )
  }
  if (status.index !== 'old') return null
  return (
    <div className={line}>
      <span>
        {status.indexed_at === null ? 'Newer sessions may be missing.' : `CASS last read the sessions ${formatRelative(status.indexed_at)}. Newer ones may be missing.`}
      </span>
      <Button size="sm" onClick={build}>Read all sessions again</Button>
    </div>
  )
}
