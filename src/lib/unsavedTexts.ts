import { draftKey, isDirty, setDraft as setField, useFieldDrafts } from '../stores/fieldDrafts'
import { useNewIssue } from '../stores/newIssue'
import { QUICK_CAPTURE_KEY } from '../stores/quickCaptureTitle'
import { useSpecDrafts } from '../stores/specDrafts'
import { useTextDrafts } from '../stores/textDrafts'
import { isRecord } from './isRecord'
import { FIELD_LABELS, type IssueField } from './issueFields'
import { browserStorage, type StorageLike } from './storage'

/** Something that was typed and neither saved nor sent. */
export interface UnsavedText {
  key: string
  /** What it is and where: "Comment on harbor-12". */
  place: string
  /** The folder of the project or city. */
  project: string | null
  text: string
  /** Throws it away and returns how to bring it back. Missing where only another window can. */
  discard?: () => () => void
}

/** Drafts of `textDrafts`, by the first part of their key. The rest is the project and an ID. */
const TEXT_PLACES: Record<string, (id: string) => string> = {
  answer: id => `Answer about ${id}`,
  comment: id => `Comment on ${id}`,
  note: () => 'Ruflo note',
  mail: id => `Reply to mail ${id}`,
  session: id => `Message to session ${id}`,
  formula: id => `Values for formula ${id}`,
  'new-change': () => 'New OpenSpec change',
  'new-mail': () => 'New mail',
  'new-mail-subject': () => 'Subject of a new mail',
}
/** Kept next to an answer. They hold no text. */
const NO_TEXT = new Set(['choice', 'commented'])

function textDrafts(): UnsavedText[] {
  const { drafts, setDraft } = useTextDrafts.getState()
  return Object.entries(drafts).flatMap(([key, text]) => {
    const [kind, project = null, id = ''] = key.split('\n')
    if (NO_TEXT.has(kind) || !text.trim()) return []
    return [{
      key: `text\n${key}`, place: TEXT_PLACES[kind]?.(id) ?? 'Text', project, text,
      discard: () => { setDraft(key, ''); return () => setDraft(key, text) },
    }]
  })
}

function fieldDrafts(): UnsavedText[] {
  return Object.entries(useFieldDrafts.getState().drafts).flatMap(([key, draft]) => {
    if (!isDirty(key, draft)) return []
    const [project, id, field = 'description'] = key.split('\n')
    return [{
      key: `field\n${key}`, place: `${FIELD_LABELS[field as IssueField]} of ${id}`, project, text: draft.text,
      discard: () => { setField(key, null); return () => setField(draftKey(project, id, field as IssueField), draft) },
    }]
  })
}

function specDrafts(): UnsavedText[] {
  const { drafts, setDraft, removeDraft } = useSpecDrafts.getState()
  return Object.entries(drafts).flatMap(([key, draft]) => {
    if (!draft.text.trim() || draft.text.trimEnd() === draft.base?.trimEnd()) return []
    const [project, change, , kind] = JSON.parse(key) as string[]
    return [{
      key: `spec\n${key}`, place: `${kind === 'edit' ? 'Requirement' : 'Comment'} in ${change}`, project, text: draft.text,
      discard: () => { removeDraft(key); return () => setDraft(key, draft) },
    }]
  })
}

function newIssues(): UnsavedText[] {
  return Object.entries(useNewIssue.getState().drafts).flatMap(([project, draft]) => {
    const text = [draft.title, draft.description].map(part => part.trim()).filter(Boolean).join(' ')
    if (!text) return []
    const set = (change: (drafts: Record<string, typeof draft>) => Record<string, typeof draft>) =>
      useNewIssue.setState(state => ({ drafts: change(state.drafts) }))
    return [{
      key: `issue\n${project}`, place: 'New issue', project, text,
      discard: () => {
        set(({ [project]: _discarded, ...others }) => others)
        return () => set(drafts => ({ ...drafts, [project]: draft }))
      },
    }]
  })
}

/** Quick Capture is a window of its own, so only its storage can be read here. */
function quickCapture(storage: StorageLike | null): UnsavedText[] {
  try {
    const stored: unknown = JSON.parse(storage?.getItem(QUICK_CAPTURE_KEY) ?? 'null')
    const title = isRecord(stored) && isRecord(stored.state) ? stored.state.title : null
    return typeof title === 'string' && title.trim() ? [{ key: 'quick-capture', place: 'Quick Capture window', project: null, text: title }] : []
  } catch {
    return []
  }
}

export const unsavedTexts = (storage = browserStorage()): UnsavedText[] =>
  [...fieldDrafts(), ...textDrafts(), ...specDrafts(), ...newIssues(), ...quickCapture(storage)]
