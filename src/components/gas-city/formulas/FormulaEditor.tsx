import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { GAS_CITY_KEY } from '../useGasCity'

const START = `formula = ""
description = ""

[requires]
formula_compiler = ">=2.0.0"

[[steps]]
id = "first"
title = "First step"
description = "What the agent does"

[[steps]]
id = "second"
title = "Second step"
needs = ["first"]
`

const NAME_LINE = /^formula[ \t]*=.*$/m

/**
 * Edits a formula of the city, or a new one when `known` is null.
 * Only fetch source on request. Keep the original in this dialog, independent of list refreshes.
 */
export function FormulaEditor({ path, name: known, onClose }: { path: string; name: string | null; onClose: () => void }) {
  const id = useId()
  const [entered, setEntered] = useState('')
  const name = known ?? entered.trim()
  const client = useQueryClient()
  const [edited, setDraft] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'save' | 'discard' | null>(null)
  const read = useQuery({
    queryKey: ['city-formula-source', path, known],
    queryFn: () => unwrap(commands.readCityFormulaSource(path, known!)), enabled: known !== null,
    retry: false, gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const original = known === null ? START : read.data
  const draft = edited ?? original ?? ''
  const save = useMutation({
    networkMode: 'always',
    mutationFn: () => unwrap(commands.saveCityFormula(path, name, known === null ? null : read.data!, draft)),
    onSuccess: () => {
      onClose()
      void client.invalidateQueries({ queryKey: [GAS_CITY_KEY, 'formulas', path] })
    },
    onSettled: () => setConfirm(null),
    retry: false, gcTime: 0,
  })
  const check = useMutation({
    networkMode: 'always', retry: false, gcTime: 0,
    mutationFn: () => unwrap(commands.validateCityFormula(path, name, draft)),
  })
  const write = (text: string) => { save.reset(); check.reset(); setDraft(text) }
  const dirty = original !== undefined && original !== draft
  const isBusy = !!confirm || save.isPending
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
        <Dialog.Header>{known === null ? 'New formula' : `Edit ${known}`}</Dialog.Header>
        <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-4 text-sm">
          <p className="break-all text-(--color-fg-muted)">City · {path}</p>
          {known !== null && read.isPending && <p role="status">Reading formula…</p>}
          {read.isError && <p role="alert">Only city-local formulas are editable. {errorMessage(read.error)}</p>}
          {known === null && (
            <Field id={id} label="Name" helper="Letters, digits, hyphens and underscores.">
              <TextInput id={id} value={entered} maxLength={64} readOnly={isBusy} onChange={event => {
                setEntered(event.target.value)
                write(draft.replace(NAME_LINE, () => `formula = "${event.target.value.trim()}"`))
              }} />
            </Field>
          )}
          {original !== undefined && (
            <textarea
              aria-label="Formula TOML" value={draft} spellCheck={false} readOnly={isBusy}
              onChange={event => write(event.target.value)}
              className="h-[40vh] w-full resize-y rounded-md border border-(--color-border-control) bg-(--color-bg) p-3 font-mono text-sm"
            />
          )}
          {check.data && (check.data.length === 0
            ? <p role="status">No errors were found.</p>
            : <ul role="alert" className="list-disc space-y-1 pl-5 text-(--color-danger-fg)">{check.data.map(problem => <li key={problem} className="whitespace-pre-wrap break-words">{problem}</li>)}</ul>)}
          {check.isError && <p role="alert" className="whitespace-pre-wrap break-words text-(--color-danger-fg)">{errorMessage(check.error)}</p>}
          {save.isError && <p role="alert" className="whitespace-pre-wrap break-words text-(--color-danger-fg)">{errorMessage(save.error)}</p>}
          {confirm === 'save' && <p role="alert">{known === null ? `Create ${name} in this city?` : `Replace ${name} in this city?`} Gas City will validate the draft before saving. Future runs will use {known === null ? 'these' : 'the new'} steps.</p>}
          {confirm === 'discard' && <p role="alert">{known === null ? 'Discard this formula?' : `Discard your changes to ${known}?`}</p>}
        </div>
        <Dialog.Footer>
          {confirm
            ? <>
                <Button disabled={save.isPending} onClick={() => setConfirm(null)}>Keep editing</Button>
                {confirm === 'save'
                  ? <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Confirm save</Button>
                  : <Button variant="danger" onClick={close}>Discard changes</Button>}
              </>
            : <>
                <Button onClick={close}>Cancel</Button>
                {original !== undefined && <Button loading={check.isPending} disabled={!name || !draft.trim()} onClick={() => check.mutate()}>Check</Button>}
                {original !== undefined && <Button variant="primary" disabled={!dirty || !name || !draft.trim()} onClick={() => setConfirm('save')}>Review save…</Button>}
              </>}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
