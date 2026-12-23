import { describe, expect, it } from 'vitest'
import type { StuckWorker } from '../../bindings'
import { workerCauses } from './workerCauses'

const worker = (more: Partial<StuckWorker> = {}): StuckWorker => ({
  problem: 'idle', agent: 'alpha/codex', stops: 0, waiting: 0, provider: 'Codex CLI', is_codex: true, model: 'gpt-5.5',
  sandboxed: true, evidence: [], ...more,
})
const ids = (more?: Partial<StuckWorker>) => workerCauses(worker(more)).map(cause => cause.id)
const found = (more?: Partial<StuckWorker>) => workerCauses(worker(more)).filter(cause => cause.isFound).map(cause => cause.id)
const words = (more?: Partial<StuckWorker>) => JSON.stringify(workerCauses(worker(more)))

describe('why a worker does not get on', () => {
  it('starts with what fits what was seen', () => {
    expect(ids()).toEqual(['model', 'question', 'database'])
    expect(ids({ problem: 'replaced' })[0]).toBe('database')
    expect(ids({ problem: 'unfinished' })[0]).toBe('git')
  })
  it('calls a cause found only when the data says so', () => {
    for (const problem of ['idle', 'replaced', 'unfinished'] as const) expect(found({ problem })).toEqual([])
    expect(found({ problem: 'replaced', evidence: ['task_unreadable'] })).toEqual(['database'])
    expect(found({ problem: 'unfinished', evidence: ['git_read_only'] })).toEqual(['git'])
  })
  it('names the model when it is known', () => {
    expect(words()).toContain('gpt-5.5')
    expect(words({ model: null })).toContain('does not say which model')
  })
  it('blames the sandbox only where there can be one', () => {
    for (const problem of ['idle', 'replaced', 'unfinished'] as const) {
      expect(words({ problem })).toContain('outside the sandbox')
      expect(words({ problem, sandboxed: false })).not.toContain('prefix_rule')
      expect(words({ problem, is_codex: false, sandboxed: null })).not.toMatch(/codex/i)
      expect(words({ problem, is_codex: null, sandboxed: null })).toContain('If the worker runs Codex')
    }
  })
  it('says what the rules allow, and that they do not cover other commands in a chain', () => {
    expect(words({ problem: 'replaced' })).toContain('both can start other programs')
    expect(words({ problem: 'unfinished' })).toContain('every part of a chained command')
  })
  it('asks managers for nothing technical', () => {
    for (const problem of ['idle', 'replaced', 'unfinished'] as const) {
      for (const cause of workerCauses(worker({ problem }))) expect(cause.manager).not.toMatch(/`|sandbox|toml|terminal|\bgc\b/)
    }
  })
})
