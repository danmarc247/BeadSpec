import { useState } from 'react'
import type { EditorChoice, EditorFile } from '../../bindings'
import { useSettings } from '../../contexts/SettingsContext'
import { isComplete } from '../../lib/editorChoice'
import { closeEditorChooser, useEditorChooser } from '../../stores/editorChooser'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { EditorPicker } from './EditorPicker'
import { openInEditor } from './useOpenInEditor'

/** Asks for the editor when a file is opened for the first time. */
export function EditorChooser() {
  const file = useEditorChooser(state => state.file)
  return (
    <Dialog.Root open={file !== null} onOpenChange={open => { if (!open) closeEditorChooser() }}>
      <Dialog.Content data-tour="editor-chooser" aria-describedby={undefined}>
        {file && <Content file={file} />}
      </Dialog.Content>
    </Dialog.Root>
  )
}

function Content({ file }: { file: EditorFile }) {
  const { settings, updateSettings } = useSettings()
  const [editor, setEditor] = useState<EditorChoice | null>(settings.editor)
  const save = () => {
    if (!isComplete(editor)) return
    updateSettings({ editor })
    closeEditorChooser()
    void openInEditor(editor, file)
  }
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={event => { event.preventDefault(); save() }}>
      <Dialog.Header>Which editor do you use?</Dialog.Header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
        <p className="text-sm text-(--color-fg-muted)">BeadSpec+ opens files in it from now on. You can change this in Settings.</p>
        <EditorPicker value={editor} onChange={setEditor} />
      </div>
      <Dialog.Footer>
        <Button type="button" onClick={closeEditorChooser}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!isComplete(editor)}>Open file</Button>
      </Dialog.Footer>
    </form>
  )
}
