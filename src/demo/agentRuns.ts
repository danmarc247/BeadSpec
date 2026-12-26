import { emit } from '@tauri-apps/api/event'
import {
  WORKING_AGENT_DRIVERS,
  type AgentDriverKind,
  type AgentRunAnswer,
  type AgentRunEnvelope,
  type AgentRunEvent,
  type AgentRunLog,
  type AgentRunSummary,
  type ChangeWorktree,
  type LocalAgentCost,
  type WorktreeRemoveOutcome,
} from '../bindings'
import { fail, type CommandHandlers } from './ipc'

interface DemoWorktreeRecord {
  worktree: ChangeWorktree
  dirtyFiles: string[]
}

interface DemoRunRecord {
  summary: AgentRunSummary
  events: AgentRunEnvelope[]
  nextSeq: number
}

const slugOf = (change: string) => change.replace(/^\d{4}-\d\d-\d\d-/, '')

export function createAgentRunHandlers(repoName: string): Pick<
  CommandHandlers,
  | 'listChangeWorktrees'
  | 'createChangeWorktree'
  | 'removeChangeWorktree'
  | 'listAgentRuns'
  | 'startAgentRun'
  | 'answerAgentRun'
  | 'stopAgentRun'
  | 'getAgentRunLog'
  | 'listLocalAgentCosts'
> {
  const worktrees = new Map<string, DemoWorktreeRecord>()
  const runs = new Map<string, DemoRunRecord>()
  let runCounter = 1

  // Pre-seed one completed build run on add-berth-reservations so cost/token views have data.
  runs.set('demo-run-0', {
    summary: {
      run_id: 'demo-run-0',
      project_path: `/home/dev/${repoName}`,
      change_name: 'add-berth-reservations',
      mode: 'build',
      driver: 'fake',
      permission_mode: 'workspace_write',
      limits: { max_duration_secs: 900, max_cost_usd_estimate: 5, max_turns: 16 },
      status: 'completed',
      worktree_path: null,
      started_at_ms: Date.now() - 35 * 60_000,
      ended_at_ms: Date.now() - 28 * 60_000,
      turns: 6,
      input_tokens: 18_400,
      output_tokens: 4_600,
      cost_usd_estimate: 0.31,
      pending_requests: 0,
      last_message: 'Added overlap exclusion constraint and 409 regression test.',
      stop_reason: null,
    },
    events: [],
    nextSeq: 1,
  })

  // Pre-seed one dirty worktree on rotate-webhook-keys for safety-confirmation demos.
  worktrees.set('rotate-webhook-keys', {
    worktree: {
      path: `/home/dev/${repoName}-worktrees/rotate-webhook-keys`,
      branch: 'change/rotate-webhook-keys',
      head: '8d2a91f',
      is_main: false,
      is_dirty: true,
      uncommitted_count: 2,
      unpushed_commits: 1,
    },
    dirtyFiles: [' M src/webhooks/keys.ts', '?? src/webhooks/keys.test.ts'],
  })

  const pushEvent = async (record: DemoRunRecord, event: AgentRunEvent) => {
    const envelope: AgentRunEnvelope = {
      run_id: record.summary.run_id,
      seq: record.nextSeq++,
      event,
    }
    record.events.push(envelope)
    await emit('agent-run-event', envelope)
  }

  return {
    listChangeWorktrees: (_projectPath, changeName) => {
      const slug = slugOf(changeName)
      const entry = worktrees.get(slug)
      return entry ? [{ ...entry.worktree }] : []
    },

    createChangeWorktree: (_projectPath, changeName, baseRef) => {
      const slug = slugOf(changeName)
      if (!slug || slug.includes('..') || slug.includes('/') || slug.startsWith('-')) {
        return fail(`“${changeName}” is not a valid change name.`)
      }
      const existing = worktrees.get(slug)
      if (existing) return { ...existing.worktree }

      const created: ChangeWorktree = {
        path: `/home/dev/${repoName}-worktrees/${slug}`,
        branch: `change/${slug}`,
        head: baseRef?.trim() ? baseRef.trim().slice(0, 12) : '4be1c07',
        is_main: false,
        is_dirty: false,
        uncommitted_count: 0,
        unpushed_commits: 0,
      }
      worktrees.set(slug, { worktree: created, dirtyFiles: [] })
      return { ...created }
    },

    removeChangeWorktree: (_projectPath, changeName, worktreePath, confirmed): WorktreeRemoveOutcome => {
      const slug = slugOf(changeName)
      const entry = worktrees.get(slug)
      if (!entry || entry.worktree.path !== worktreePath) {
        return fail(`“${worktreePath}” is not a registered worktree for change “${changeName}”.`)
      }
      if ((entry.worktree.is_dirty || entry.worktree.unpushed_commits > 0) && !confirmed) {
        return {
          outcome: 'needs_confirmation',
          path: worktreePath,
          dirty_files: [...entry.dirtyFiles],
          unpushed_commits: entry.worktree.unpushed_commits,
          reason: `This worktree has ${entry.dirtyFiles.length} uncommitted changes and ${entry.worktree.unpushed_commits} unmerged commit. Confirm before removing it.`,
        }
      }
      worktrees.delete(slug)
      return { outcome: 'removed', path: worktreePath }
    },

    listAgentRuns: (projectPath, changeName) => {
      return [...runs.values()]
        .map(record => ({ ...record.summary }))
        .filter(summary => summary.project_path === projectPath && (!changeName || summary.change_name === changeName))
        .sort((a, b) => (b.started_at_ms ?? 0) - (a.started_at_ms ?? 0))
    },

    startAgentRun: async (request) => {
      if (!(WORKING_AGENT_DRIVERS as readonly AgentDriverKind[]).includes(request.driver)) {
        return fail('BeadSpec+ cannot run this coding agent yet. Use the practice agent here, or copy the prompt of this change into your coding agent.')
      }
      const now = Date.now()
      const runId = `demo-run-${runCounter++}`
      const limits = request.limits ?? {
        max_duration_secs: request.mode === 'build' ? 900 : 300,
        max_cost_usd_estimate: request.mode === 'build' ? 5 : request.mode === 'draft' ? 2 : 1,
        max_turns: request.mode === 'build' ? 16 : 8,
      }
      const summary: AgentRunSummary = {
        run_id: runId,
        project_path: request.project_path,
        change_name: request.change_name,
        worktree_path: request.worktree_path ?? null,
        driver: request.driver,
        mode: request.mode,
        permission_mode: request.permission_mode,
        limits,
        status: 'running',
        started_at_ms: now,
        ended_at_ms: null,
        turns: 1,
        input_tokens: 420,
        output_tokens: 150,
        cost_usd_estimate: 0.02,
        pending_requests: 0,
        last_message: null,
        stop_reason: null,
      }
      const record: DemoRunRecord = { summary, events: [], nextSeq: 1 }
      runs.set(runId, record)

      const slug = slugOf(request.change_name)
      await pushEvent(record, {
        kind: 'started',
        run_id: runId,
        session_id: `fake-session-${runId}`,
        driver: request.driver,
        mode: request.mode,
        permission_mode: request.permission_mode,
        model: 'fake-agent-1',
        ts_ms: now,
      })

      if (request.mode === 'explore') {
        const text = `Reviewed the existing specs for ${request.change_name}. Two constraints stand out: the daily waiting list runs at 06:00, and cancelled reservations stay in yearly occupancy reports.`
        record.summary.last_message = text
        record.summary.status = 'waiting_for_input'
        record.summary.pending_requests = 1
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-m1`,
          role: 'assistant',
          text,
          streaming: false,
          ts_ms: now + 10,
        })
        await pushEvent(record, {
          kind: 'note',
          id: 'note-waitlist',
          title: 'Daily waiting list runs at 06:00',
          body: 'Freed berths are reassigned in the morning batch.',
          status: 'open',
          source: 'agent',
          ts_ms: now + 15,
        })
        await pushEvent(record, {
          kind: 'decision',
          id: 'dec-history',
          title: 'Cancelled reservations stay visible in history',
          why: 'Required for the annual harbor occupancy report.',
          confirmed_by_user: false,
          ts_ms: now + 20,
        })
        await pushEvent(record, {
          kind: 'question',
          request_id: `${runId}-q1`,
          question_id: 'cutoff',
          prompt: 'Until when may a skipper cancel a reservation?',
          why: 'Determines whether the berth can be offered to the waiting list.',
          options: [
            { id: '24h', label: 'Up to 24 hours before arrival', description: 'Matches the daily 06:00 waiting list run.' },
            { id: 'any', label: 'Any time before arrival', description: 'Simpler policy, but berths may stay empty.' },
          ],
          recommended: '24h',
          answered: null,
          ts_ms: now + 25,
        })
        await pushEvent(record, {
          kind: 'usage',
          turns: 1,
          input_tokens: 420,
          output_tokens: 150,
          cost_usd_estimate: 0.02,
          duration_secs: 1,
          ts_ms: now + 30,
        })
      } else if (request.mode === 'draft') {
        const draftSummary = `Draft documents generated for ${request.change_name}.`
        record.summary.last_message = draftSummary
        record.summary.status = 'completed'
        record.summary.ended_at_ms = now + 40
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-d1`,
          role: 'assistant',
          text: draftSummary,
          streaming: false,
          ts_ms: now + 10,
        })
        await pushEvent(record, {
          kind: 'draft',
          id: `${runId}-draft`,
          summary: draftSummary,
          files: [
            {
              path: 'proposal.md',
              kind: 'changed',
              content: `## Why\n\nSkippers need a clear cancellation cut-off and reliable berth reservation rules for ${slug}.\n\n## What Changes\n\n- Enforce a 24-hour cancellation window aligned with the 06:00 waiting list\n- Retain cancelled reservations in the occupancy history\n`,
            },
            {
              path: 'design.md',
              kind: 'changed',
              content: `## Context\n\nDerived from exploration notes for ${slug}.\n\n## Decisions\n\n- Store cancellations as a status transition rather than deleting records.\n- Trigger waiting-list notification when a berth is released before cut-off.\n`,
            },
            {
              path: 'tasks.md',
              kind: 'changed',
              content: '## 1. Reservations\n\n- [ ] 1.1 Enforce cancellation cut-off window\n- [ ] 1.2 Keep cancelled reservations in history reports\n',
            },
          ],
          ts_ms: now + 20,
        })
        await pushEvent(record, {
          kind: 'usage',
          turns: 1,
          input_tokens: 580,
          output_tokens: 240,
          cost_usd_estimate: 0.03,
          duration_secs: 1,
          ts_ms: now + 30,
        })
        await pushEvent(record, {
          kind: 'completed',
          summary: draftSummary,
          ts_ms: now + 40,
        })
      } else {
        // Build mode: mark worktree dirty if present and pause for explicit tool approval.
        const wt = worktrees.get(slug)
        if (wt) {
          wt.worktree.is_dirty = true
          wt.worktree.uncommitted_count = 1
          wt.dirtyFiles = [` M openspec/changes/${request.change_name}/tasks.md`]
        }
        const msg = `Build started for ${request.change_name} (${request.permission_mode.replace(/_/g, ' ')}). Checking workspace tests before applying edits.`
        record.summary.last_message = msg
        record.summary.status = 'waiting_for_input'
        record.summary.pending_requests = 1
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-b1`,
          role: 'assistant',
          text: msg,
          streaming: false,
          ts_ms: now + 10,
        })
        await pushEvent(record, {
          kind: 'tool_request',
          request_id: `${runId}-tool-1`,
          tool_name: 'Bash',
          action: { kind: 'command', command: 'bun run test:unit', cwd: request.worktree_path ?? null },
          decision: 'ask',
          reason: 'Running “bun run test:unit” requires explicit approval.',
          resolved: null,
          ts_ms: now + 20,
        })
        await pushEvent(record, {
          kind: 'usage',
          turns: 1,
          input_tokens: 640,
          output_tokens: 180,
          cost_usd_estimate: 0.04,
          duration_secs: 1,
          ts_ms: now + 25,
        })
      }

      return { ...record.summary }
    },

    answerAgentRun: async (runId: string, answer: AgentRunAnswer) => {
      const record = runs.get(runId)
      if (!record) return fail(`Agent run “${runId}” is not currently active.`)
      const now = Date.now()

      if (answer.kind === 'question_answer') {
        record.summary.pending_requests = Math.max(0, record.summary.pending_requests - 1)
        record.summary.status = 'running'
        record.summary.turns += 1
        record.summary.cost_usd_estimate = Number(((record.summary.cost_usd_estimate ?? 0) + 0.02).toFixed(2))
        await pushEvent(record, {
          kind: 'question',
          request_id: answer.request_id,
          question_id: 'cutoff',
          prompt: '',
          why: null,
          options: [],
          recommended: null,
          answered: answer.answer,
          ts_ms: now,
        })
        await pushEvent(record, {
          kind: 'decision',
          id: `dec-${answer.request_id}`,
          title: `Cancellation cut-off: ${answer.answer}`,
          why: 'Answered in Explore.',
          confirmed_by_user: true,
          ts_ms: now + 5,
        })
        const reply = `Recorded your decision: ${answer.answer}. Ready to turn these notes into a draft.`
        record.summary.last_message = reply
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-ans-${record.nextSeq}`,
          role: 'assistant',
          text: reply,
          streaming: false,
          ts_ms: now + 10,
        })
        await pushEvent(record, {
          kind: 'usage',
          turns: record.summary.turns,
          input_tokens: record.summary.input_tokens + 220,
          output_tokens: record.summary.output_tokens + 90,
          cost_usd_estimate: record.summary.cost_usd_estimate,
          duration_secs: 2,
          ts_ms: now + 15,
        })
      } else if (answer.kind === 'tool_approval') {
        record.summary.pending_requests = Math.max(0, record.summary.pending_requests - 1)
        record.summary.status = 'running'
        record.summary.turns += 1
        record.summary.cost_usd_estimate = Number(((record.summary.cost_usd_estimate ?? 0) + 0.03).toFixed(2))
        const reason = answer.allow
          ? (answer.allow_in_run ? 'Approved by user for this run.' : 'Approved once by user.')
          : 'Denied by user.'
        await pushEvent(record, {
          kind: 'tool_request',
          request_id: answer.request_id,
          tool_name: 'Bash',
          action: { kind: 'command', command: 'bun run test:unit', cwd: record.summary.worktree_path },
          decision: answer.allow ? 'allow' : 'deny',
          reason,
          resolved: answer.allow,
          ts_ms: now,
        })
        const reply = answer.allow
          ? 'Command approved. Continuing work on the next task (use Stop to end the run early).'
          : 'Command denied. Continuing without running tests (use Stop to end the run).'
        record.summary.last_message = reply
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-tool-res-${record.nextSeq}`,
          role: 'assistant',
          text: reply,
          streaming: false,
          ts_ms: now + 10,
        })
        await pushEvent(record, {
          kind: 'usage',
          turns: record.summary.turns,
          input_tokens: record.summary.input_tokens + 310,
          output_tokens: record.summary.output_tokens + 110,
          cost_usd_estimate: record.summary.cost_usd_estimate,
          duration_secs: 3,
          ts_ms: now + 15,
        })
      } else {
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-u-${record.nextSeq}`,
          role: 'user',
          text: answer.text,
          streaming: false,
          ts_ms: now,
        })
        record.summary.turns += 1
        record.summary.cost_usd_estimate = Number(((record.summary.cost_usd_estimate ?? 0) + 0.01).toFixed(2))
        const reply = `Noted: "${answer.text}". Updated exploration context.`
        record.summary.last_message = reply
        await pushEvent(record, {
          kind: 'message',
          id: `${runId}-a-${record.nextSeq}`,
          role: 'assistant',
          text: reply,
          streaming: false,
          ts_ms: now + 10,
        })
      }

      return { ...record.summary }
    },

    stopAgentRun: async (runId: string) => {
      const record = runs.get(runId)
      if (!record) return fail(`Agent run “${runId}” was not found.`)
      const now = Date.now()
      record.summary.status = 'stopped'
      record.summary.pending_requests = 0
      record.summary.ended_at_ms = now
      record.summary.stop_reason = 'Stopped by user.'
      await pushEvent(record, {
        kind: 'stopped',
        reason: 'Stopped by user.',
        ts_ms: now,
      })
      return { ...record.summary }
    },

    getAgentRunLog: (runId: string): AgentRunLog => {
      const record = runs.get(runId)
      if (!record) return fail(`Agent run “${runId}” was not found.`)
      return {
        run: { ...record.summary },
        events: [...record.events],
        truncated: false,
      }
    },

    listLocalAgentCosts: (projectPath: string): LocalAgentCost[] => [
      {
        session_id: 'demo-claude-session-1',
        agent: 'claude-code',
        model: 'claude-sonnet-4-5-20250929',
        project_cwd: projectPath,
        issue_id: `${repoName}-9k2.2`,
        input_tokens: 42_000,
        output_tokens: 8_500,
        cache_tokens: 120_000,
        model_calls: 4,
        cost_usd_estimate: 0.29,
        unpriced: 0,
        updated_at_ms: Date.now() - 18 * 60_000,
      },
      {
        session_id: 'demo-codex-session-1',
        agent: 'codex',
        model: 'o3',
        project_cwd: projectPath,
        issue_id: `${repoName}-4fd`,
        input_tokens: 30_000,
        output_tokens: 6_000,
        cache_tokens: 15_000,
        model_calls: 2,
        cost_usd_estimate: 0.12,
        unpriced: 0,
        updated_at_ms: Date.now() - 45 * 60_000,
      },
    ],
  }
}
