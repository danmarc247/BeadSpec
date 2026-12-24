import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { CommandDialog } from '../../cli/CommandAction'
import type { CliDraft } from '../../cli/form'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Field, TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { hostOf } from '../shared/commands'
import { addressOf, browseForCity, folderProblem } from './cityFolder'

export const SELECT = 'w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-3 py-1.5 text-sm text-(--color-fg)'

interface CityDialogProps {
  project: string | null
  title: string
  command: 'init' | 'register'
  about: ReactNode
  folderHelper: string
  /** The options of the command, from what was entered. */
  flags?: CliDraft['flags']
  /** Shown with the exact command, before it runs. */
  intro: ReactNode
  children?: ReactNode
  onClose: () => void
  /** The command ended without an error. */
  onDone: (address: string) => void
}

/** Asks for the folder and the name of a city, then shows the command and runs it. */
export function CityDialog({ project, title, command, about, folderHelper, flags, intro, children, onClose, onDone }: CityDialogProps) {
  const id = useId()
  const [folder, setFolder] = useState('')
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [asked, setAsked] = useState(false)
  const [done, setDone] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const wrong = folderProblem(folder)
    setProblem(wrong)
    if (!wrong) setAsked(true)
  }
  const browse = async () => {
    const chosen = await browseForCity(folder)
    setProblem(chosen.problem)
    if (chosen.folder) setFolder(chosen.folder)
  }
  if (asked) {
    return (
      <CommandDialog
        program="gc" command={command} place={{ projectPath: project }} intro={intro}
        preset={{ args: { path: folder.trim() }, flags: { ...flags, name: name.trim() } }}
        onDone={() => setDone(true)}
        onClose={() => { if (done) onDone(addressOf(folder, project)); else setAsked(false) }}
      />
    )
  }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose() }}>
      <Dialog.Content size="form">
        <Dialog.Header>{title}</Dialog.Header>
        <Dialog.Body>
          <form id={id} className="space-y-4" onSubmit={submit}>
            <div className="space-y-2 text-(--color-fg-muted)">{about}</div>
            <Field id={`${id}-folder`} label="Folder" helper={folderHelper} error={problem ?? undefined}>
              <div className="flex flex-wrap gap-2">
                <TextInput
                  id={`${id}-folder`} className="min-w-0 flex-1 basis-56" value={folder} invalid={problem !== null} placeholder="/home/you/my-city"
                  aria-describedby={problem ? `${id}-folder-error` : `${id}-folder-helper`} autoComplete="off" autoCapitalize="off" spellCheck={false}
                  onChange={event => { setFolder(event.target.value); setProblem(null) }}
                />
                {(!project || hostOf(project) === null) && <Button leadingIcon={<Icon name="FolderOpen" size="sm" />} onClick={() => void browse()}>Choose a folder…</Button>}
              </div>
            </Field>
            {children}
            <Field id={`${id}-name`} label="Name (optional)" helper="Otherwise the city has the name of its folder.">
              <TextInput id={`${id}-name`} value={name} autoComplete="off" spellCheck={false} onChange={event => setName(event.target.value)} />
            </Field>
          </form>
        </Dialog.Body>
        <Dialog.Footer>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form={id} variant="primary">Review…</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
