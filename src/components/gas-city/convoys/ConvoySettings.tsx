import type { ConvoyDetail } from '../../../bindings'
import { CommandAction } from '../../cli/CommandAction'
import { useCityPlace } from '../shared/cityContext'

const MERGE: Record<string, string> = { direct: 'pushed to the branch', mr: 'merge request', local: 'merged without pushing' }

/** What was chosen when the convoy was made. */
export function ConvoyFacts({ convoy: { owner, target, merge, notify, owned } }: { convoy: ConvoyDetail }) {
  const facts = [
    target && ['Target branch', target], merge && ['Merge method', MERGE[merge] ?? merge], owner && ['Owner', owner], notify && ['Notify', notify],
    owned && ['End', 'stays open until it is finished by hand'],
  ].filter(fact => !!fact)
  if (facts.length === 0) return null
  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {facts.map(([name, value]) => <div key={name} className="min-w-0"><dt className="text-xs text-(--color-fg-muted)">{name}</dt><dd className="break-words">{value}</dd></div>)}
    </dl>
  )
}

export function ConvoyCommands({ convoy: { bead, owned } }: { convoy: ConvoyDetail }) {
  const place = { ...useCityPlace(), rig: bead.rig }
  const args = { 'convoy-id': bead.id }
  return (
    <div className="flex flex-wrap gap-2">
      <CommandAction program="gc" command="convoy target" place={place} preset={{ args }} fields={['branch']} intro={<p>Agents bring the work on these issues to this branch. Issues that are being worked on already may keep the old one.</p>}>
        Change target branch…
      </CommandAction>
      {owned && (
        <CommandAction
          program="gc" command="convoy land" place={place} preset={{ args, flags: { 'dry-run': 'true' } }}
          next={[{ label: 'Finish convoy…', preset: { flags: { 'dry-run': '' } }, intro: <p>The convoy is closed. Who is entered under “Notify” gets a mail.</p> }]}
        >
          Finish convoy…
        </CommandAction>
      )}
    </div>
  )
}
