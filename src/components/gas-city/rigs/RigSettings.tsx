import type { RigRow } from '../../../bindings'
import { CommandAction } from '../../cli/CommandAction'
import { useCityControls } from '../control/controls'
import { Operations } from '../operations/Operations'
import { costs } from '../providers/providerText'
import { useCityPlace } from '../shared/cityContext'

/** What can be changed in a rig after it was added. */
export function RigSettings({ rig: { name } }: { rig: Pick<RigRow, 'name'> }) {
  const place = useCityPlace()
  const { canChange } = useCityControls()
  if (!canChange) return null
  return (
    <details>
      <summary className="cursor-pointer text-xs text-(--color-fg-muted)">Change this rig</summary>
      <div className="mt-2 space-y-2">
        <CommandAction
          program="gc" command="rig restart" place={place} preset={{ args: { name } }} aria-label={`Restart its agents (${name})`}
          intro={<p>All sessions of {name} stop at once, also in the middle of a step. Gas City starts its agents again shortly after. {costs(null)}</p>}
        >
          Restart its agents…
        </CommandAction>
        <Operations id={name} options={['change_branch', 'change_prefix', 'move_rig', 'remove_rig']} />
        <CommandAction
          program="gc" command="rig set-endpoint" place={place} preset={{ args: { rig: name } }} aria-label={`Choose its database (${name})`}
          fields={['inherit', 'external', 'self', 'host', 'port', 'user', 'dry-run', 'force', 'adopt-unverified']}
          intro={<p>A rig normally uses the database server of its city. Choose Inherit for that, External for a server on another computer, or Self for its own server on this computer. External and Self need a port. With Dry run, Gas City only shows what would change. Where Beads runs the database itself, Gas City refuses the change and names the command to use.</p>}
        >
          Choose its database…
        </CommandAction>
      </div>
    </details>
  )
}
