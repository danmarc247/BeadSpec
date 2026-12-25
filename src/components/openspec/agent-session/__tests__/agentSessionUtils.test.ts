import { describe, expect, it } from 'vitest'
import type { AgentRunEnvelope } from '../../../../bindings'
import {
  buildDraftFromNotes,
  defaultLimitsForMode,
  describeToolAction,
  projectRunEvents,
} from '../agentSessionUtils'

describe('agentSessionUtils', () => {
  it('projects messages, notes, questions, decisions, tools, drafts, and usage', () => {
    const envelopes: AgentRunEnvelope[] = [
      {
        run_id: 'r1',
        seq: 1,
        event: {
          kind: 'message',
          id: 'm1',
          role: 'assistant',
          text: 'Analyzed cancellation policy.',
          streaming: false,
          ts_ms: 100,
        },
      },
      {
        run_id: 'r1',
        seq: 2,
        event: {
          kind: 'note',
          id: 'n1',
          title: 'Waiting list runs at 06:00',
          body: 'Daily batch.',
          status: 'open',
          source: 'agent',
          ts_ms: 101,
        },
      },
      {
        run_id: 'r1',
        seq: 3,
        event: {
          kind: 'question',
          request_id: 'q1',
          question_id: 'cutoff',
          prompt: 'Which cut-off window?',
          why: 'Affects waiting list.',
          options: [{ id: '24h', label: '24 hours', description: null }],
          recommended: '24h',
          answered: null,
          ts_ms: 102,
        },
      },
      {
        run_id: 'r1',
        seq: 4,
        event: {
          kind: 'question',
          request_id: 'q1',
          question_id: 'cutoff',
          prompt: '',
          why: null,
          options: [],
          recommended: null,
          answered: '24 hours',
          ts_ms: 103,
        },
      },
      {
        run_id: 'r1',
        seq: 5,
        event: {
          kind: 'decision',
          id: 'd1',
          title: 'Keep cancelled history',
          why: 'Audit trail.',
          confirmed_by_user: false,
          ts_ms: 104,
        },
      },
      {
        run_id: 'r1',
        seq: 6,
        event: {
          kind: 'usage',
          turns: 2,
          input_tokens: 500,
          output_tokens: 200,
          cost_usd_estimate: 0.04,
          duration_secs: 5,
          ts_ms: 105,
        },
      },
    ]

    const projected = projectRunEvents(
      envelopes,
      [{ id: 'u1', title: 'Keep offline support', body: null, status: 'open', source: 'user' }],
      new Set(['d1']),
    )

    expect(projected.messages).toHaveLength(1)
    expect(projected.notes).toHaveLength(2)
    expect(projected.questions[0].answered).toBe('24 hours')
    expect(projected.questions[0].prompt).toBe('Which cut-off window?')
    expect(projected.decisions[0].confirmed_by_user).toBe(true)
    expect(projected.usage.turns).toBe(2)
    expect(projected.usage.cost_usd_estimate).toBe(0.04)

    const draft = buildDraftFromNotes(
      '2026-12-24-cancel-berth',
      projected.notes,
      projected.decisions,
      projected.questions,
    )
    expect(draft.files.map(f => f.path)).toEqual(['proposal.md', 'design.md', 'tasks.md'])
    expect(draft.files[0].content).toContain('Keep cancelled history')
  })

  it('formats tool actions and defaults safely', () => {
    expect(describeToolAction({ kind: 'read', path: 'README.md' })).toBe('Read README.md')
    expect(describeToolAction({ kind: 'write', path: 'src/a.ts' })).toBe('Write src/a.ts')
    expect(describeToolAction({ kind: 'command', command: 'bun test', cwd: null })).toBe('bun test')
    expect(defaultLimitsForMode('explore').max_cost_usd_estimate).toBeLessThanOrEqual(2)
    expect(defaultLimitsForMode('build').max_duration_secs).toBeGreaterThan(0)
  })
})
