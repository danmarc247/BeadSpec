import type { CitySummary, PackUndo } from '../../../bindings'
import { formatRelative } from '../../../lib/format/date'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { doneText } from './packChange'
import { useUndoPackChange } from './usePacks'

/** The last change of the packs or settings, with the way back. */
export function LastChange({ city, last, className = '' }: { city: CitySummary; last: PackUndo; className?: string }) {
  const undo = useUndoPackChange(city)
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm text-(--color-fg-muted) ${className}`}>
      <Icon name="History" size="sm" className="shrink-0" />
      <span className="min-w-0 flex-1 basis-60">{last.interrupted ? `BeadSpec+ was closed during a change (${doneText(last.change)}), so the settings may be incomplete.` : `Last change: ${doneText(last.change)}, ${formatRelative(last.at)}.`}</span>
      <Button size="sm" loading={undo.isPending} onClick={() => undo.mutate()}>{last.interrupted ? 'Put the settings back' : 'Undo'}</Button>
    </div>
  )
}
