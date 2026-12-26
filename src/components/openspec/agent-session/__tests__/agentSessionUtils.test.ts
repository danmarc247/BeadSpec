import { describe, expect, it } from 'vitest'
import type { AgentRunEnvelope } from '../../../../bindings'
import {
  defaultLimitsForMode,
  describeToolAction,
  draftPrompt,
  planningContext,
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

    const projected = projectRunEvents(envelopes)

    expect(projected.messages).toHaveLength(1)
    expect(projected.notes).toHaveLength(1)
    expect(projected.questions[0].answered).toBe('24 hours')
    expect(projected.questions[0].prompt).toBe('Which cut-off window?')
    expect(projected.usage.turns).toBe(2)
    expect(projected.usage.cost_usd_estimate).toBe(0.04)
  })

  it('collects what several runs found, without mixing up entries that share an id', () => {
    const decision = (title: string, confirmed_by_user: boolean): AgentRunEnvelope => ({
      run_id: 'r', seq: 1, event: { kind: 'decision', id: 'd1', title, why: null, confirmed_by_user, ts_ms: 1 },
    })
    const question = (prompt: string, answered: string | null): AgentRunEnvelope => ({
      run_id: 'r', seq: 2, event: { kind: 'question', request_id: 'q1', question_id: 'q', prompt, why: null, options: [], recommended: null, answered, ts_ms: 2 },
    })
    const context = planningContext([
      { runId: 'r1', isCurrent: false, projection: projectRunEvents([decision('Keep history', true), question('Old and open', null)]) },
      { runId: 'r2', isCurrent: false, projection: projectRunEvents([decision('Send mails', false), question('Which window?', '24 hours')]) },
      { runId: 'r3', isCurrent: true, projection: projectRunEvents([decision('Keep history', false), question('Who pays?', null)]) },
    ], [{ id: 'mine', title: 'Works offline', body: null }], new Set(['d1\nSend mails']))

    expect(context.decisions.map(({ title, confirmed_by_user }) => [title, confirmed_by_user])).toEqual([['Keep history', true], ['Send mails', true]])
    expect(context.questions.map(({ prompt }) => prompt)).toEqual(['Which window?', 'Who pays?'])
    expect(new Set(context.questions.map(({ request_id }) => request_id)).size).toBe(2)
    expect(draftPrompt('cancel-berth', context)).toBe([
      'Draft proposal, specs, design, and tasks for cancel-berth.',
      'Notes:\n- Works offline',
      'Decisions:\n- Keep history (confirmed)\n- Send mails (confirmed)',
      'Answered questions:\n- Which window? Answer: 24 hours',
      'Open questions:\n- Who pays?',
    ].join('\n\n'))
  })

  it('formats tool actions and defaults safely', () => {
    expect(describeToolAction({ kind: 'read', path: 'README.md' })).toBe('Read README.md')
    expect(describeToolAction({ kind: 'write', path: 'src/a.ts' })).toBe('Write src/a.ts')
    expect(describeToolAction({ kind: 'command', command: 'bun test', cwd: null })).toBe('bun test')
    expect(defaultLimitsForMode('explore').max_cost_usd_estimate).toBeLessThanOrEqual(2)
    expect(defaultLimitsForMode('build').max_duration_secs).toBeGreaterThan(0)
  })
})
