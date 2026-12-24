import { create } from 'zustand'
import type { EditorFile } from '../bindings'

/** The file that waits for the choice of an editor. */
export const useEditorChooser = create<{ file: EditorFile | null }>(() => ({ file: null }))
export const askForEditor = (file: EditorFile) => useEditorChooser.setState({ file })
export const closeEditorChooser = () => useEditorChooser.setState({ file: null })
