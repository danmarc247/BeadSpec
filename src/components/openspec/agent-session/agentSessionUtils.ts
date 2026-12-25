import type {
  AgentDriverKind,
  AgentRunEnvelope,
  AgentRunMode,
  DraftFilePreview,
  PermissionMode,
  PolicyDecision,
  QuestionOption,
  RunLimits,
  ToolAction,
} from '../../../bindings'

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

/** Projects a chronological list of agent envelopes into UI state for Explore, Draft, and Build. */
export function projectRunEvents(
  envelopes: readonly AgentRunEnvelope[],
  userNotes: readonly SessionNote[] = [],
  confirmedDecisionIds: ReadonlySet<string> = new Set(),
): SessionProjection {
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
          confirmed_by_user: event.confirmed_by_user || confirmedDecisionIds.has(event.id),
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

  for (const note of userNotes) {
    notesMap.set(note.id, note)
  }
  for (const [id, dec] of decisionsMap) {
    if (confirmedDecisionIds.has(id) && !dec.confirmed_by_user) {
      decisionsMap.set(id, { ...dec, confirmed_by_user: true })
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

/** Synthesizes draft files locally from accumulated notes and decisions when no agent draft exists yet. */
export function buildDraftFromNotes(
  change: string,
  notes: readonly SessionNote[],
  decisions: readonly SessionDecision[],
  questions: readonly SessionQuestion[],
): SessionDraft {
  const slug = change.replace(/^\d{4}-\d\d-\d\d-/, '')
  const settled = decisions.filter(d => d.confirmed_by_user)
  const proposed = decisions.filter(d => !d.confirmed_by_user)
  const openQuestions = questions.filter(q => q.answered === null)

  const proposalLines = [
    '## Why',
    '',
    notes[0]?.title
      ? `${notes[0].title}${notes[0].body ? ` — ${notes[0].body}` : ''}`
      : `Define and implement ${slug}.`,
    '',
    '## What Changes',
    '',
    ...(settled.length > 0
      ? settled.map(d => `- ${d.title}`)
      : proposed.length > 0
        ? proposed.map(d => `- ${d.title} (pending confirmation)`)
        : [`- Deliver the scoped behavior for ${slug}`]),
  ]

  const designLines = [
    '## Context',
    '',
    ...(notes.length > 0
      ? notes.map(n => `- **${n.title}**${n.body ? `: ${n.body}` : ''}`)
      : ['- Derived from the exploration session notes.']),
    '',
    '## Decisions',
    '',
    ...(decisions.length > 0
      ? decisions.map(d => `- ${d.title}${d.why ? ` (${d.why})` : ''}`)
      : ['- No settled decisions recorded yet.']),
    ...(openQuestions.length > 0
      ? ['', '## Open Questions', '', ...openQuestions.map(q => `- [ ] ${q.prompt}`)]
      : []),
  ]

  const tasksLines = [
    '## 1. Implementation',
    '',
    ...(decisions.length > 0
      ? decisions.map((d, index) => `- [ ] 1.${index + 1} Implement: ${d.title}`)
      : [`- [ ] 1.1 Implement ${slug}`]),
  ]

  return {
    id: `local-draft-${slug}`,
    summary: `Draft outline built from ${notes.length} notes and ${decisions.length} decisions.`,
    files: [
      { path: 'proposal.md', kind: 'changed', content: `${proposalLines.join('\n')}\n` },
      { path: 'design.md', kind: 'changed', content: `${designLines.join('\n')}\n` },
      { path: 'tasks.md', kind: 'changed', content: `${tasksLines.join('\n')}\n` },
    ],
  }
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

export const DRIVER_LABELS: Record<AgentDriverKind, { label: string; external: boolean; note: string }> = {
  fake: {
    label: 'Fake agent (local test harness)',
    external: false,
    note: 'Runs the local fake agent over stdio with no network calls and zero cost.',
  },
  claude: {
    label: 'Claude Code (opt-in external)',
    external: true,
    note: 'Uses your installed Claude Code CLI with user-only settings and asking permissions.',
  },
  codex: {
    label: 'Codex (opt-in external)',
    external: true,
    note: 'Uses your installed Codex app-server with untrusted approval policy.',
  },
  acp: {
    label: 'ACP CLI (opt-in external)',
    external: true,
    note: 'Uses a configured ACP-compatible CLI (Gemini, OpenCode, or Copilot) with project config off.',
  },
  custom: {
    label: 'Custom CLI (opt-in external)',
    external: true,
    note: 'Runs a user-specified binary speaking the BeadSpec+ JSON-lines protocol.',
  },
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
