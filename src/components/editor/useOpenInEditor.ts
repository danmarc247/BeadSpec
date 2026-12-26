import type { EditorChoice, EditorFile } from '../../bindings'
import { useSettings } from '../../contexts/SettingsContext'
import { commands } from '../../ipc'
import { isComplete } from '../../lib/editorChoice'
import { askForEditor } from '../../stores/editorChooser'
import { useToastStore } from '../../stores/toasts'

/** Opens the file. When that fails, the message offers its path, if it may be opened at all. */
export async function openInEditor(editor: EditorChoice, file: EditorFile): Promise<void> {
  const { add } = useToastStore.getState()
  const result = await commands.openInEditor(editor, file).catch((error: unknown) => (
    { status: 'error' as const, error: { message: String(error), path: null } }
  ))
  if (result.status === 'ok') return
  const { message, path } = result.error
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path!)
      add({ message: 'Copied the path' })
    } catch {
      add({ message: 'Could not copy the path' })
    }
  }
  add({
    message, key: 'open-in-editor', duration: 15_000,
    action: path === null ? undefined : { label: 'Copy path', onClick: () => void copy() },
  })
}

/** Opens a file in the chosen editor, or asks for one first. */
export function useOpenInEditor(): (file: EditorFile) => Promise<void> {
  const { settings: { editor } } = useSettings()
  return async file => (isComplete(editor) ? openInEditor(editor, file) : askForEditor(file))
}
