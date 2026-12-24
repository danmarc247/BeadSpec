import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { CitySummary, PackAccess } from '../../../bindings'
import { commands } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandDialog } from '../../cli/CommandAction'
import { Button } from '../../ui/Button'
import { Skeleton } from '../../ui/Skeleton'
import { Fold } from '../shared/Panel'
import { GAS_CITY_KEY } from '../useGasCity'
import { AddAccess } from './AddAccess'
import { usePackAccess, usePlaceOf } from './usePackAccess'

const KINDS: Record<PackAccess['kind'], (value: string) => string> = {
  token: () => 'Token, saved by BeadSpec+',
  token_file: value => `Token in ${value}`,
  variable: value => `Environment variable ${value}`,
  program: value => `Program ${value}`,
  ssh_key: value => `SSH key ${value}`,
}

/** The access entries for private repositories of packs. */
export function AccessList({ city }: { city: CitySummary }) {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<PackAccess | null>(null)
  const list = usePackAccess(city, open)
  const place = usePlaceOf(city)
  const client = useQueryClient()
  const reload = () => void client.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'pack-access'] })

  return (
    <Fold summary="Access to private repositories" onToggle={setOpen}>
      <div className="space-y-3 p-4 text-sm">
        <p className="text-(--color-fg-muted)">Gas City uses these entries when it downloads a pack. They name a file, a variable or a program, not the token.</p>
        {list.isPending && open && <Skeleton className="h-9 w-full" />}
        {list.isError && <p role="alert">{errorMessage(list.error)}</p>}
        {list.data?.length === 0 && <p>There are no entries.</p>}
        {list.data && list.data.length > 0 && (
          <ul aria-label="Access entries" className="divide-y divide-(--color-border)">
            {list.data.map(entry => (
              <li key={`${entry.address} ${entry.kind} ${entry.value} ${entry.everywhere}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2">
                <div className="min-w-0 flex-1 basis-60 [overflow-wrap:anywhere]">
                  <p className="font-medium">{entry.address ?? 'Every server'}</p>
                  <p className="text-xs text-(--color-fg-muted)">{KINDS[entry.kind](entry.value)}{entry.from_environment ? '. Set in the environment, without an entry' : entry.everywhere ? '. For all cities' : '. Only for this city'}</p>
                </div>
                {!entry.from_environment && entry.address !== null && (
                  <Button size="sm" aria-label={`Remove access to ${entry.address}`} onClick={() => setRemoving(entry)}>Remove…</Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Button size="sm" onClick={() => setAdding(true)}>Add access…</Button>
        {adding && <AddAccess city={city} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload() }} />}
        {removing?.address && (
          <CommandDialog
            program="gc" command="import credential remove" place={place} onClose={() => setRemoving(null)}
            preset={{ args: { match: removing.address }, flags: removing.everywhere ? { global: 'true' } : {} }}
            intro={<p>Packs from {removing.address} can then no longer be downloaded or updated, if they are not public. Files that are already downloaded stay.{removing.kind === 'token' && ' BeadSpec+ also deletes the file with the token.'}</p>}
            onDone={() => { if (removing.kind === 'token') void commands.discardPackToken(removing.value); reload() }}
          />
        )}
      </div>
    </Fold>
  )
}
