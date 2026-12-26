import type {
  AgentRunEnvelope,
  AgentRunMode,
  DraftFilePreview,
  PermissionMode,
  PolicyDecision,
  QuestionOption,
  RunLimits,
  ToolAction,
} from '../../../bindings'
import type { OwnNote } from '../../../stores/agentSession'

export interface SessionMessage {
  id: string
  role: string
  text: string
  ts_ms: number
}

export interface SessionNote {
  id: string
  title: string
  body: string | null
  status: string
  source: 'agent' | 'user'
}

export interface SessionQuestion {
  request_id: string
  question_id: string
  prompt: string
  why: string | null
  options: QuestionOption[]
  recommended: string | null
  answered: string | null
}

export interface SessionDecision {
  id: string
  title: string
  why: string | null
  confirmed_by_user: boolean
}

export interface SessionToolRequest {
  request_id: string
  tool_name: string
  action: ToolAction
  decision: PolicyDecision
  reason: string
  resolved: boolean | null
}

export interface SessionDraft {
  id: string
  summary: string
  files: DraftFilePreview[]
}

export interface SessionUsage {
  turns: number
  input_tokens: number
  output_tokens: number
  cost_usd_estimate: number
  duration_secs: number
}

export interface SessionProjection {
  messages: SessionMessage[]
  notes: SessionNote[]
  questions: SessionQuestion[]
  decisions: SessionDecision[]
  toolRequests: SessionToolRequest[]
  draft: SessionDraft | null
  warnings: string[]
  usage: SessionUsage
}

/** Projects the events of one run, in order, into what Explore, Draft and Build show. */
export function projectRunEvents(envelopes: readonly AgentRunEnvelope[]): SessionProjection {
  const messages: SessionMessage[] = []
  const notesMap = new Map<string, SessionNote>()
  const questionsMap = new Map<string, SessionQuestion>()
  const decisionsMap = new Map<string, SessionDecision>()
  const toolsMap = new Map<string, SessionToolRequest>()
  const warnings: string[] = []
  let draft: SessionDraft | null = null
  const usage: SessionUsage = {
    turns: 0,
    input_tokens: 0,
    output_tokens: 0,
    cost_usd_estimate: 0,
    duration_secs: 0,
  }

  for (const { event } of envelopes) {
    switch (event.kind) {
      case 'message': {
        const idx = messages.findIndex(m => m.id === event.id)
        const item: SessionMessage = {
          id: event.id,
          role: event.role,
          text: event.text,
          ts_ms: event.ts_ms ?? 0,
        }
        if (idx >= 0) messages[idx] = item
        else messages.push(item)
        break
      }
      case 'note': {
        notesMap.set(event.id, {
          id: event.id,
          title: event.title,
          body: event.body,
          status: event.status,
          source: event.source === 'user' ? 'user' : 'agent',
        })
        break
      }
      case 'question': {
        const existing = questionsMap.get(event.request_id)
        if (existing) {
          questionsMap.set(event.request_id, {
            ...existing,
            prompt: event.prompt || existing.prompt,
            why: event.why ?? existing.why,
            options: event.options.length > 0 ? event.options : existing.options,
            recommended: event.recommended ?? existing.recommended,
            answered: event.answered ?? existing.answered,
          })
        } else {
          questionsMap.set(event.request_id, {
            request_id: event.request_id,
            question_id: event.question_id,
            prompt: event.prompt,
            why: event.why,
            options: event.options,
            recommended: event.recommended,
            answered: event.answered,
          })
        }
        break
      }
      case 'decision': {
        decisionsMap.set(event.id, {
          id: event.id,
          title: event.title,
          why: event.why,
          confirmed_by_user: event.confirmed_by_user,
        })
        break
      }
      case 'draft': {
        draft = {
          id: event.id,
          summary: event.summary,
          files: event.files,
        }
        break
      }
      case 'tool_request': {
        toolsMap.set(event.request_id, {
          request_id: event.request_id,
          tool_name: event.tool_name,
          action: event.action,
          decision: event.decision,
          reason: event.reason,
          resolved: event.resolved,
        })
        break
      }
      case 'usage': {
        usage.turns = event.turns
        usage.input_tokens = event.input_tokens
        usage.output_tokens = event.output_tokens
        usage.cost_usd_estimate = event.cost_usd_estimate ?? 0
        usage.duration_secs = event.duration_secs
        break
      }
      case 'warning': {
        warnings.push(event.message)
        break
      }
      case 'failed': {
        warnings.push(event.message)
        break
      }
      case 'started':
      case 'completed':
      case 'stopped':
        break
    }
  }

  return {
    messages,
    notes: [...notesMap.values()],
    questions: [...questionsMap.values()],
    decisions: [...decisionsMap.values()],
    toolRequests: [...toolsMap.values()],
    draft,
    warnings,
    usage,
  }
}

/** What was found out about a change, over all of its runs. */
export interface PlanningContext {
  notes: SessionNote[]
  decisions: SessionDecision[]
  questions: SessionQuestion[]
}

/** Agents reuse short ids in every run, so the title is needed to tell two entries apart. */
const entryKey = (id: string, title: string) => `${id}\n${title}`

/**
 * Notes, decisions and answers of all runs, oldest run first, with those of the user. Of the questions
 * of earlier runs only the answered ones are left, because nobody waits for the others any more.
 */
export function planningContext(
  runs: readonly { runId: string; projection: SessionProjection; isCurrent: boolean }[],
  ownNotes: readonly OwnNote[],
  confirmed: ReadonlySet<string>,
): PlanningContext {
  const notes = new Map<string, SessionNote>()
  const decisions = new Map<string, SessionDecision>()
  const questions: SessionQuestion[] = []
  for (const { runId, projection, isCurrent } of runs) {
    for (const note of projection.notes) {
      const id = entryKey(note.id, note.title)
      notes.set(id, { ...note, id })
    }
    for (const decision of projection.decisions) {
      const id = entryKey(decision.id, decision.title)
      const isConfirmed = decision.confirmed_by_user || confirmed.has(id) || (decisions.get(id)?.confirmed_by_user ?? false)
      decisions.set(id, { ...decision, id, confirmed_by_user: isConfirmed })
    }
    if (isCurrent) questions.push(...projection.questions)
    else questions.push(...projection.questions.filter(q => q.answered !== null).map(q => ({ ...q, request_id: entryKey(runId, q.request_id) })))
  }
  return {
    notes: [...notes.values(), ...ownNotes.map((note): SessionNote => ({ ...note, status: 'open', source: 'user' }))],
    decisions: [...decisions.values()],
    questions,
  }
}

/** The request for a draft, with everything that was found out so far. */
export function draftPrompt(change: string, { notes, decisions, questions }: PlanningContext): string {
  const list = (title: string, lines: readonly string[]) => (lines.length > 0 ? [`${title}:\n${lines.map(line => `- ${line}`).join('\n')}`] : [])
  const withReason = (title: string, reason: string | null) => (reason ? `${title}: ${reason}` : title)
  return [
    `Draft proposal, specs, design, and tasks for ${change}.`,
    ...list('Notes', notes.map(note => withReason(note.title, note.body))),
    ...list('Decisions', decisions.map(({ title, why, confirmed_by_user }) => withReason(`${title} (${confirmed_by_user ? 'confirmed' : 'not confirmed yet'})`, why))),
    ...list('Answered questions', questions.filter(q => q.answered !== null).map(q => `${q.prompt} Answer: ${q.answered}`)),
    ...list('Open questions', questions.filter(q => q.answered === null).map(q => withReason(q.prompt, q.why))),
  ].join('\n\n')
}

/** Formats a ToolAction into a readable single-line summary. */
export function describeToolAction(action: ToolAction): string {
  switch (action.kind) {
    case 'read':
      return `Read ${action.path}`
    case 'write':
      return `Write ${action.path}`
    case 'command':
      return action.command
    case 'other':
      return `${action.name}: ${action.detail}`
  }
}

export const PERMISSION_LABELS: Record<PermissionMode, { label: string; description: string }> = {
  plan_only: {
    label: 'Plan only',
    description: 'Can read workspace files. All writes and shell commands are denied by Rust.',
  },
  ask_before_write: {
    label: 'Ask before write',
    description: 'Can read workspace files and run read-only checks. Every write or other command asks first.',
  },
  workspace_write: {
    label: 'Workspace write',
    description: 'Can write non-sensitive files in the active workspace. Sensitive paths and non-safe commands still ask.',
  },
}

export function defaultLimitsForMode(mode: AgentRunMode): RunLimits {
  if (mode === 'build') {
    return { max_duration_secs: 900, max_cost_usd_estimate: 5, max_turns: 16 }
  }
  if (mode === 'draft') {
    return { max_duration_secs: 300, max_cost_usd_estimate: 2, max_turns: 8 }
  }
  return { max_duration_secs: 300, max_cost_usd_estimate: 1, max_turns: 8 }
}
