import type { EditorChoice } from '../bindings'
import { isRecord } from './isRecord'

type OwnEditor = Extract<EditorChoice, { kind: 'own' }>

/** What the fields for another program start with. */
export const OWN_EDITOR: OwnEditor = { kind: 'own', program: '', arguments: '{file}' }

export const hasFilePlace = (args: string) => args.includes('{file}')

/** Whether a file can be opened with it. Someone may have stopped halfway through the fields. */
export function isComplete(editor: EditorChoice | null): editor is EditorChoice {
  return editor !== null && (editor.kind === 'found' || (editor.program.trim() !== '' && hasFilePlace(editor.arguments)))
}

/** The saved choice, or null when there is none that can be read. */
export function readEditorChoice(raw: unknown): EditorChoice | null {
  if (!isRecord(raw)) return null
  if (raw.kind === 'found' && typeof raw.id === 'string') return { kind: 'found', id: raw.id }
  if (raw.kind === 'own' && typeof raw.program === 'string' && typeof raw.arguments === 'string') {
    return { kind: 'own', program: raw.program, arguments: raw.arguments }
  }
  return null
}
