import { useId, useRef, useState } from 'react'
import type { CitySummary } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { CommandDialog } from '../../cli/CommandAction'
import { Notice } from '../../openspec/parts'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { usePlaceOf } from './usePackAccess'

type Way = 'token' | 'token-file' | 'token-env' | 'ssh-key-file' | 'helper'

const WAYS: readonly { way: Way; title: string; text: string; label: string; helper: string; placeholder?: string }[] = [
  { way: 'token', title: 'Token', text: 'For addresses with https.', label: 'Token', helper: 'BeadSpec+ saves it in a file that only your account on this computer can read. Gas City reads the file.' },
  { way: 'token-file', title: 'File with a token', text: 'The file stays where it is.', label: 'Full path of the file', helper: 'Gas City refuses a file that others can read.', placeholder: '/home/me/.config/packs-token' },
  { way: 'token-env', title: 'Environment variable', text: 'Must also be set where the city runs.', label: 'Name of the variable', helper: 'Only the name is saved.', placeholder: 'PACKS_TOKEN' },
  { way: 'ssh-key-file', title: 'SSH key', text: 'For addresses with ssh or git@.', label: 'Full path of the private key', helper: 'Gas City uses the key without asking for a passphrase.', placeholder: '/home/me/.ssh/id_ed25519' },
  { way: 'helper', title: 'Program', text: 'Prints the access data, like a credential helper of git.', label: 'Command', helper: 'It is saved as readable text. Do not write a token into it.', placeholder: '/usr/bin/pass-git-helper' },
]

interface Ready { args: Record<string, string>; flags: Record<string, string>; written: string | null }

/** Asks how Gas City gets into a private repository, and saves it with `gc import credential add`. */
export function AddAccess({ city, address = '', onClose, onDone }: { city: CitySummary; address?: string; onClose: () => void; onDone: () => void }) {
  const id = useId()
  const place = usePlaceOf(city)
  const [match, setMatch] = useState(address)
  const [username, setUsername] = useState('')
  const [way, setWay] = useState<Way>('token')
  const [value, setValue] = useState('')
  const [everywhere, setEverywhere] = useState(false)
  const [ready, setReady] = useState<Ready | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const saved = useRef(false)
  const chosen = WAYS.find(entry => entry.way === way)!

  async function next() {
    if (!match.trim() || !value.trim()) { setProblem('Enter the server and the access data first.'); return }
    setProblem(null)
    setBusy(true)
    try {
      // The token goes from this field into a file. It is not kept in a cache or an argument.
      const written = way === 'token' ? await unwrap(commands.savePackToken(value)) : null
      const flags: Record<string, string> = { [way === 'token' ? 'token-file' : way]: written ?? value.trim() }
      if (username.trim()) flags.username = username.trim()
      if (everywhere) flags.global = 'true'
      setValue('')
      setReady({ args: { match: match.trim() }, flags, written })
    } catch (error) {
      setProblem(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  function leave() {
    if (saved.current) { onDone(); return }
    // Without the entry, no one needs the file.
    if (ready?.written) void commands.discardPackToken(ready.written)
    onClose()
  }

  if (ready) {
    return (
      <CommandDialog
        program="gc" command="import credential add" place={place} preset={ready} onDone={() => { saved.current = true }} onClose={leave}
        intro={<p>Gas City uses this entry for {ready.args.match}, {everywhere ? 'in all cities on this computer' : `only in ${city.name}`}. The command contains no token.</p>}
      />
    )
  }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <Dialog.Content size="form">
        <Dialog.Header>Add access to a repository</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-4" autoComplete="off" onSubmit={event => { event.preventDefault(); void next() }}>
            <Field id={`${id}-match`} label="Server, or server and path" helper="Without https://. The entry with the longest matching path is used.">
              <TextInput id={`${id}-match`} aria-describedby={`${id}-match-helper`} value={match} spellCheck={false} autoCapitalize="none" placeholder="git.example.org/team" onChange={event => setMatch(event.target.value)} />
            </Field>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Kind of access</legend>
              <div className="space-y-2">
                {WAYS.map(entry => (
                  <Choice key={entry.way} name={`${id}-way`} value={entry.way} checked={entry.way === way} onChoose={() => { setWay(entry.way); setValue('') }}>
                    <span className="min-w-0 flex-1"><span className="block font-medium">{entry.title}</span><span className="block text-xs text-(--color-fg-muted)">{entry.text}</span></span>
                  </Choice>
                ))}
              </div>
            </fieldset>
            <Field key={way} id={`${id}-value`} label={chosen.label} helper={chosen.helper}>
              <TextInput id={`${id}-value`} type={way === 'token' ? 'password' : 'text'} autoComplete="off" aria-describedby={`${id}-value-helper`} value={value} spellCheck={false} autoCapitalize="none" placeholder={chosen.placeholder} onChange={event => setValue(event.target.value)} />
            </Field>
            {way !== 'ssh-key-file' && (
              <Field id={`${id}-user`} label="User name (optional)" helper="Most servers with tokens take the preset x-access-token.">
                <TextInput id={`${id}-user`} aria-describedby={`${id}-user-helper`} value={username} spellCheck={false} autoCapitalize="none" onChange={event => setUsername(event.target.value)} />
              </Field>
            )}
            <label className="flex items-start gap-2.5 text-sm">
              <input type="checkbox" checked={everywhere} onChange={event => setEverywhere(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-(--color-accent)" />
              <span>Use it for all cities on this computer</span>
            </label>
            {problem && <Notice tone="danger" role="alert">{problem}</Notice>}
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary" loading={busy}>Review…</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
