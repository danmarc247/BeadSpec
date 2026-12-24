import type { UseQueryResult } from '@tanstack/react-query'
import type { CityPack, CityPacks, CitySummary, GcInstall, PackIssue } from '../../../bindings'
import { errorMessage } from '../../../lib/errorMessage'
import { ErrorState } from '../../ui/ErrorState'
import { Icon } from '../../ui/Icon'
import { Skeleton } from '../../ui/Skeleton'
import { CopyCommand } from '../shared/CopyCommand'
import { gcCommand } from '../shared/commands'
import { needsMissingGc } from '../shared/cityContext'
import { Fold, Nothing, Panel } from '../shared/Panel'
import { PlainButton } from '../shared/PlainButton'
import { Problems } from '../shared/Problems'
import { Pill } from '../shared/StatePill'
import { samePack, scopeText, updateFor, versionOf, type PackRow } from './packModel'
import { PackPicture, PartCounts } from './parts'

const sameScope = (a: CityPack['scope'], b: PackIssue['scope']) => JSON.stringify(a) === JSON.stringify(b)

/** What `gc import check` found, in the words of the page. */
const ISSUES: Record<string, string> = {
  'missing-lockfile': 'The list of exact versions (packs.lock) is missing.',
  'missing-lock-entry': 'Gas City has not written down which version of it to use.',
  'lock-constraint-mismatch': 'The version in use is not the one in the settings of the city.',
  'missing-cache': 'Its downloaded files are missing on this computer.',
  'cache-worktree-dirty': 'Its downloaded files were changed. This breaks every city that uses them.',
}
export const issueText = ({ code, text }: PackIssue) => ISSUES[code] ?? text

/** The packs that the city uses, with updates and problems. */
export function InThisCity({ city, gc, query, rows, onOpen }: {
  city: CitySummary
  gc: GcInstall
  query: UseQueryResult<CityPacks>
  rows: PackRow[]
  onOpen: (name: string) => void
}) {
  if (query.isPending) return <Panel title="In this city" icon="Building"><div role="status" aria-label="Loading the packs of the city" className="p-4"><Skeleton className="h-9 w-full" /></div></Panel>
  if (query.isError) return <ErrorState title="Could not read the packs of this city" description={errorMessage(query.error)} retry={() => void query.refetch()} />
  const { packs, issues, checked, info } = query.data
  // The banner above says that gc is missing, and how to install it.
  if (needsMissingGc(city, gc)) return null
  if (packs.length === 0 && info.problems.length > 0) return <Problems title="Gas City could not list the packs of this city." problems={info.problems} />
  const own = packs.filter(({ built_in }) => !built_in)
  const builtIn = packs.filter(({ built_in }) => built_in)
  const general = issues.filter(({ pack }) => pack === null)
  const broken = issues.length > 0

  return (
    <Panel
      title="In this city" icon="Building" tour="city-packs"
      aside={checked && !broken && packs.length > 0 && <span className="flex items-center gap-1.5"><Icon name="Check" size="sm" className="text-(--color-success)" />Checked, all files are complete</span>}
    >
      {broken && (
        <div className="space-y-2 border-b border-(--color-border) bg-(--color-warning)/10 px-4 py-3 text-sm">
          <p className="flex items-center gap-2 font-medium"><Icon name="TriangleAlert" size="sm" className="shrink-0 text-(--color-warning)" />Something is wrong with the packs of this city</p>
          {general.map(issue => <p key={issue.code} className="text-(--color-fg-muted)">{issueText(issue)}</p>)}
          <CopyCommand label="This downloads the missing files again" command={gcCommand(city.path, 'import', 'install')} className="max-w-xl" />
        </div>
      )}
      {own.length === 0
        ? <Nothing icon="Package">This city has only the packs that come with Gas City. Choose one below to see what it would add.</Nothing>
        : (
          <ul className="divide-y divide-(--color-border)" aria-label="Packs of this city">
            {own.map(pack => (
              <CityPackRow
                key={`${JSON.stringify(pack.scope)} ${pack.name}`} pack={pack} listed={rows.length > 0} row={rows.find(row => samePack(row.pack.source, pack.source))} onOpen={onOpen}
                issues={issues.filter(issue => issue.pack === pack.name && sameScope(pack.scope, issue.scope))}
              />
            ))}
          </ul>
        )}
      {builtIn.length > 0 && (
        <div className="border-t border-(--color-border) p-2">
          <Fold summary={`${builtIn.length} ${builtIn.length === 1 ? 'pack comes' : 'packs come'} with Gas City`}>
            <p className="px-4 pt-3 text-sm text-(--color-fg-muted)">Every city needs them. They are updated together with Gas City.</p>
            <ul className="px-4 pb-3 pt-2 text-sm">
              {builtIn.map(({ name, source }) => <li key={name} className="flex flex-wrap gap-x-3"><span className="font-medium">{name}</span><span className="break-all text-(--color-fg-muted)">{source.replace('https://', '')}</span></li>)}
            </ul>
          </Fold>
        </div>
      )}
    </Panel>
  )
}

/** `listed` says whether the registry is known at all. */
function CityPackRow({ pack, listed, row, issues, onOpen }: { pack: CityPack; listed: boolean; row: PackRow | undefined; issues: PackIssue[]; onOpen: (name: string) => void }) {
  const update = updateFor(pack, row?.pack)
  const version = pack.local ? 'a folder on the computer' : versionOf(pack, row?.pack)
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <PackPicture contents={row?.lookup?.contents} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {row
            ? <PlainButton onClick={() => onOpen(row.pack.name)} className="rounded-sm font-semibold underline-offset-4 hover:underline">{row.pack.name}</PlainButton>
            : <span className="font-semibold">{pack.name}</span>}
          {version && <span className="text-xs text-(--color-fg-subtle)">{version}</span>}
          <span className="text-xs text-(--color-fg-muted)">{scopeText(pack.scope)}</span>
          {row && row.pack.name !== pack.name && <span className="text-xs text-(--color-fg-muted)">Called {pack.name} here</span>}
        </p>
        {row
          ? <PartCounts contents={row.lookup?.contents} loading={false} />
          : <p className="break-all text-xs text-(--color-fg-muted)">{listed ? 'Not from the registry: ' : 'From '}{pack.source}</p>}
        {issues.map(issue => <p key={issue.code} className="text-sm text-(--color-warning-fg)">{issueText(issue)}</p>)}
      </div>
      {update && <Pill tone="info">Version {update} is available</Pill>}
    </li>
  )
}
