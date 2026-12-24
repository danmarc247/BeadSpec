/** What `openspec update --dry-run --json` plans, and what the update would ask at a terminal. */
interface PlannedFile { path: string; action: string }

export interface UpdatePlan {
  asks: boolean
  changes: PlannedFile[]
  failures?: { tool: string; error: string }[]
  notes?: { code: string; message: string }[]
  globalSkills?: { write: string; toolSelectionPending?: boolean; changes: PlannedFile[] }
}

export interface UpdateQuestion {
  text: string
  /** What an update without an answer does. */
  unanswered: string
}

export type UpdateAnswer = 'unanswered' | 'force'

/** The plan names no question. This finds them by what it lists as undecided. */
export function updateQuestions({ globalSkills, notes = [] }: UpdatePlan): UpdateQuestion[] {
  const codes = new Set(notes.map(note => note.code))
  const questions: UpdateQuestion[] = []
  if (codes.has('global-skills')) {
    questions.push({ text: 'Replace skills in your home folder that contain edits?', unanswered: 'The update of these skills stops with an error. They stay as they are.' })
  } else if (globalSkills?.toolSelectionPending) {
    questions.push({ text: 'Set up OpenSpec skills for all projects on this computer?', unanswered: 'They are not set up.' })
  } else if (globalSkills?.write === 'possible') {
    questions.push({ text: 'Move the skills of this project to your home folder, for all projects?', unanswered: 'They stay in this project.' })
  }
  if (codes.has('legacy-tool-directories')) {
    questions.push({ text: 'Move files out of the old folder of a coding tool?', unanswered: 'They are moved.' })
  }
  if (codes.has('legacy-artifacts')) {
    questions.push({ text: 'Remove files that an older OpenSpec version created?', unanswered: 'They stay.' })
  }
  return questions.length > 0 ? questions
    : [{ text: 'OpenSpec asks a question that its preview does not name.', unanswered: 'OpenSpec uses its default answer.' }]
}

/** Edited skills in the home folder stop an update that cannot ask. */
export const canGoUnanswered = ({ notes = [] }: UpdatePlan) => !notes.some(note => note.code === 'global-skills')
