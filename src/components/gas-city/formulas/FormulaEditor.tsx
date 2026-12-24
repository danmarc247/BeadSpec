import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { GAS_CITY_KEY } from '../useGasCity'

/** Only fetch source on request. Keep the original in this dialog, independent of list refreshes. */
export function FormulaEditor({ path, name, onClose }: { path: string; name: string; onClose: () => void }) {
  const client = useQueryClient()
  const [edited, setDraft] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'save' | 'discard' | null>(null)
  const read = useQuery({
    queryKey: ['city-formula-source', path, name],
    queryFn: () => unwrap(commands.readCityFormulaSource(path, name)),
    retry: false, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const draft = edited ?? read.data ?? ''
  const save = useMutation({
    networkMode: 'always',
    mutationFn: (original: string) => unwrap(commands.saveCityFormula(path, name, original, draft)),
    onSuccess: () => {
      onClose()
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'formulas', path] })
    },
    onSettled: () => setConfirm(null),
    retry: false, gcTime: 0,
  })
  const dirty = read.data !== undefined && read.data !== draft
  const close = () => {
    if (save.isPending) return
    if (dirty && confirm !== 'discard') {
      setConfirm('discard')
      return
    }
    onClose()
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && confirm !== 'discard') close() }}>
      <Dialog.Content size="wide" aria-describedby={undefined}>
        <Dialog.Header>Edit {name}</Dialog.Header>
        <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-4 text-sm">
          <p className="break-all text-(--color-fg-muted)">City · {path}</p>
          {read.isPending && <p role="status">Reading formula…</p>}
          {read.isError && <p role="alert">Only city-local formulas are editable. {errorMessage(read.error)}</p>}
          {read.isSuccess && (
            <textarea
              aria-label="Formula TOML" value={draft} spellCheck={false} readOnly={!!confirm || save.isPending}
              onChange={event => { save.reset(); setDraft(event.target.value) }}
              className="h-[40vh] w-full resize-y rounded-md border border-(--color-border-control) bg-(--color-bg) p-3 font-mono text-sm"
            />
          )}
          {save.isError && <p role="alert" className="whitespace-pre-wrap break-words text-(--color-danger-fg)">{errorMessage(save.error)}</p>}
          {confirm === 'save' && <p role="alert">Replace {name} in this city? Gas City will validate the draft before saving. Future runs will use the new steps.</p>}
          {confirm === 'discard' && <p role="alert">Discard your changes to {name}?</p>}
        </div>
        <Dialog.Footer>
          {confirm
            ? <>
                <Button disabled={save.isPending} onClick={() => setConfirm(null)}>Keep editing</Button>
                {confirm === 'save'
                  ? <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(read.data!)}>Confirm save</Button>
                  : <Button variant="danger" onClick={close}>Discard changes</Button>}
              </>
            : <>
                <Button onClick={close}>Cancel</Button>
                {read.isSuccess && <Button variant="primary" disabled={!dirty || !draft.trim()} onClick={() => setConfirm('save')}>Review save…</Button>}
              </>}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
