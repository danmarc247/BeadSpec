import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { EditorChoice } from '../../bindings'
import { commands } from '../../ipc'
import { hasFilePlace, OWN_EDITOR } from '../../lib/editorChoice'
import { Choice } from '../ui/Choice'
import { Field, TextInput } from '../ui/Field'
import { Skeleton } from '../ui/Skeleton'

interface EditorPickerProps {
  value: EditorChoice | null
  onChange: (value: EditorChoice) => void
}

/** The editors on this computer, and fields for another program. */
export function EditorPicker({ value, onChange }: EditorPickerProps) {
  const id = useId()
  // An editor can be installed at any time.
  const { data: editors, isPending } = useQuery({ queryKey: ['editors'], queryFn: () => commands.findEditors(), staleTime: 0 })
  const [own, setOwn] = useState(value?.kind === 'own' ? value : OWN_EDITOR)
  const changeOwn = (patch: Partial<typeof own>) => {
    const next = { ...own, ...patch }
    setOwn(next)
    onChange(next)
  }
  if (isPending) return <div role="status" aria-label="Looking for editors" className="space-y-2"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>

  const found = editors ?? []
  const missing = value?.kind === 'found' && !found.some(editor => editor.id === value.id)
  return (
    <div className="flex flex-col gap-2">
      {found.length === 0 && <p className="text-sm text-(--color-fg-muted)">BeadSpec+ found no editor that it knows. Enter the program yourself.</p>}
      {missing && <p role="status" className="text-sm text-(--color-fg-muted)">The editor you chose is not on this computer any more. Choose another one.</p>}
      <div role="radiogroup" aria-label="Editor" className="flex flex-col gap-2">
        {found.map(editor => (
          <Choice
            key={editor.id} name={id} value={editor.id} checked={value?.kind === 'found' && value.id === editor.id}
            onChoose={() => onChange({ kind: 'found', id: editor.id })} className="py-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block">{editor.name}</span>
              <span className="block truncate font-mono text-xs text-(--color-fg-subtle)" title={editor.path}>{editor.path}</span>
            </span>
          </Choice>
        ))}
        <Choice name={id} value="own" checked={value?.kind === 'own'} onChoose={() => onChange(own)} className="py-2">
          <span className="min-w-0 flex-1">Another program</span>
        </Choice>
      </div>
      {value?.kind === 'own' && (
        <div className="flex flex-col gap-3 pt-1">
          <Field id={`${id}-program`} label="Program" helper="The complete path of the program">
            <TextInput
              id={`${id}-program`} aria-describedby={`${id}-program-helper`} value={own.program} spellCheck={false} className="font-mono"
              onChange={event => changeOwn({ program: event.target.value })}
            />
          </Field>
          <Field
            id={`${id}-arguments`} label="Arguments"
            helper="{file} and {line} are replaced. Put a part with spaces in double quotes"
            error={hasFilePlace(own.arguments) ? undefined : 'The place {file} is missing'}
          >
            <TextInput
              id={`${id}-arguments`} aria-describedby={`${id}-arguments-${hasFilePlace(own.arguments) ? 'helper' : 'error'}`} value={own.arguments} spellCheck={false} className="font-mono"
              invalid={!hasFilePlace(own.arguments)}
              onChange={event => changeOwn({ arguments: event.target.value })}
            />
          </Field>
        </div>
      )}
    </div>
  )
}
