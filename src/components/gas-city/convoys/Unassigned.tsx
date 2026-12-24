import type { ConvoyRow, StrandedRow } from '../../../bindings'
import { openCityDispatch } from '../../../stores/cityDispatch'
import { Button } from '../../ui/Button'
import { countIssues } from '../dispatch/dispatchText'
import { BeadButton } from '../shared/BeadButton'
import { CitySection, Truncated } from '../shared/CitySection'
import { Panel } from '../shared/Panel'
import { useStranded } from '../useGasCity'
import { convoyTitle } from './convoyDraft'

/** Issues of convoys that no agent has, with a way to send them. */
export function Unassigned({ convoys }: { convoys: ConvoyRow[] }) {
  const query = useStranded()
  return (
    <CitySection query={query} what="unassigned issues">
      {({ issues, total }) => {
        if (issues.length === 0) return null
        const ids = [...new Set(issues.map(({ convoy }) => convoy.id))]
        return (
          <Panel title="Issues without an agent" icon="Inbox" aside={countIssues(total)}>
            <ul className="divide-y divide-(--color-border)">
              {ids.map(id => <Group key={id} rows={issues.filter(({ convoy }) => convoy.id === id)} title={convoyTitle(convoys.find(({ bead }) => bead.id === id)?.bead ?? { id, title: null })} />)}
            </ul>
            <div className="px-4"><Truncated shown={issues.length} total={total} what="issues" /></div>
          </Panel>
        )
      }}
    </CitySection>
  )
}

function Group({ rows, title }: { rows: StrandedRow[]; title: string }) {
  const { convoy, issue: { project_path: project } } = rows[0]
  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words">{title} <span className="font-mono text-2xs text-(--color-fg-muted)">{convoy.id}</span></p>
        {project && (
          <Button size="sm" className="shrink-0" aria-label={`Send… ${title}`} onClick={() => openCityDispatch({ project, change: null, issues: rows.map(({ issue }) => issue.id), title, convoy: convoy.id })}>
            Send…
          </Button>
        )}
      </div>
      <ul className="space-y-1">{rows.map(({ issue }) => <li key={issue.id} className="flex min-w-0"><BeadButton bead={issue} /></li>)}</ul>
    </li>
  )
}
