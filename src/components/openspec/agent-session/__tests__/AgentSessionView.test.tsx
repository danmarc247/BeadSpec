// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentRunEvent, AgentRunSummary, DraftFilePreview, PlanningSave, SpecFile } from '../../../../bindings'
import { useProjectStore } from '../../../../hooks/useProject'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type } from '../../../../test/renderApp'
import AgentSessionView from '../AgentSessionView'

const PROJECT = '/projects/harbor'
let CHANGE = ''
let count = 0

beforeEach(() => {
  CHANGE = `change-${++count}`
  useProjectStore.setState({ activeProject: PROJECT })
})

afterEach(cleanupApps)

type RunMode = AgentRunSummary['mode']

const summary = (id: string, mode: RunMode, status: AgentRunSummary['status']): AgentRunSummary => ({
  run_id: id, project_path: PROJECT, change_name: CHANGE, worktree_path: null, driver: 'fake', mode, permission_mode: 'plan_only',
  limits: { max_duration_secs: 300, max_cost_usd_estimate: 1, max_turns: 8 }, status, started_at_ms: 1000, ended_at_ms: null,
  turns: 1, input_tokens: 200, output_tokens: 80, cost_usd_estimate: 0.01, pending_requests: 0, last_message: null, stop_reason: null,
})

const EXPLORED: AgentRunEvent[] = [
  { kind: 'message', id: 'm1', role: 'assistant', text: 'Explored the berth constraints.', streaming: false, ts_ms: 1 },
  { kind: 'note', id: 'n1', title: 'Waiting list runs at 06:00', body: 'Once a day.', status: 'open', source: 'agent', ts_ms: 2 },
  { kind: 'decision', id: 'd1', title: 'Keep cancelled entries', why: 'Needed for reporting.', confirmed_by_user: false, ts_ms: 3 },
  { kind: 'question', request_id: 'q1', question_id: 'cutoff', prompt: 'How late may a skipper cancel?', why: null, options: [{ id: '24h', label: '24 hours before', description: null }], recommended: null, answered: '24 hours before', ts_ms: 4 },
]

const drafted = (...files: [path: string, content: string][]): AgentRunEvent[] => [{
  kind: 'draft', id: 'draft', summary: 'A first outline.', ts_ms: 5,
  files: files.map(([path, content]): DraftFilePreview => ({ path, kind: 'changed', content })),
}]

/** A backend with files that check the hash, and one log per mode. */
function backend({ files = {}, events = {}, runs = [] }: { files?: Record<string, string>; events?: Partial<Record<RunMode, AgentRunEvent[]>>; runs?: RunMode[] } = {}) {
  const path = (name: string) => `openspec/changes/${CHANGE}/${name}`
  const disk = new Map(Object.entries(files).map(([name, text]) => [path(name), text]))
  const read = (name: string): SpecFile | null => {
    const text = disk.get(name)
    return text === undefined ? null : { path: name, text, hash: `hash of ${text}` }
  }
  const all: AgentRunSummary[] = runs.map((mode, i) => summary(`old-${i}`, mode, 'completed'))
  const calls = mockCommands({
    list_agent_runs: () => [...all],
    list_change_worktrees: () => [],
    start_agent_run: ({ request }) => {
      const { mode } = request as { mode: RunMode }
      const run = summary(`run-${all.length + 1}`, mode, 'completed')
      all.unshift(run)
      return run
    },
    get_agent_run_log: ({ runId }) => {
      const run = all.find(entry => entry.run_id === runId)!
      return { run, truncated: false, events: (events[run.mode] ?? []).map((event, i) => ({ run_id: run.run_id, seq: i + 1, event })) }
    },
    read_planning_file: ({ path: name }) => read(String(name)),
    save_planning_file: ({ path: name, text, expectedHash }): PlanningSave => {
      const now = read(String(name))
      if ((now?.hash ?? null) !== expectedHash) return { outcome: 'conflict', file: now }
      disk.set(String(name), String(text))
      return { outcome: 'saved', file: read(String(name))! }
    },
  })
  return {
    disk: (name: string) => disk.get(path(name)),
    write: (name: string, text: string) => disk.set(path(name), text),
    saves: () => calls.filter(call => call.command === 'save_planning_file').map(call => String(call.args.path).split('/').pop()),
    starts: () => calls.filter(call => call.command === 'start_agent_run').map(call => call.args.request as { mode: RunMode; driver: string; prompt: string }),
  }
}

async function open() {
  const app = await renderApp(<AgentSessionView project={PROJECT} change={CHANGE} slug={CHANGE} canWrite />)
  await settle()
  return app
}

const tick = (path: string) => document.querySelector<HTMLInputElement>(`input[aria-label="Include ${path}"]`)!
const text = () => document.body.textContent ?? ''

describe('the draft of a change', () => {
  it('offers nothing to save before there is a draft', async () => {
    const { saves } = backend({ files: { 'proposal.md': 'My proposal' }, events: { explore: EXPLORED }, runs: ['explore'] })
    await open()
    await click(button('Draft / Outline'))
    expect(text()).toContain('There is no draft yet')
    expect(findButton(/^Apply selected/)).toBeUndefined()
    expect(saves()).toEqual([])
  })

  it('chooses only files that do not exist yet', async () => {
    const { disk, saves } = backend({
      files: { 'proposal.md': 'My proposal' }, runs: ['draft'],
      events: { draft: drafted(['proposal.md', 'Generated proposal'], ['design.md', 'Generated design']) },
    })
    await open()
    await click(button('Draft / Outline'))
    expect(tick('proposal.md').checked).toBe(false)
    expect(tick('design.md').checked).toBe(true)

    await click(button('Apply selected (1)'))
    expect(saves()).toEqual(['design.md'])
    expect(disk('proposal.md')).toBe('My proposal')
    expect(disk('design.md')).toBe('Generated design')
  })

  it('shows the differences and asks before it replaces a file', async () => {
    const { disk, saves } = backend({
      files: { 'proposal.md': 'Same line\nMy sentence' }, runs: ['draft'],
      events: { draft: drafted(['proposal.md', 'Same line\nGenerated sentence']) },
    })
    await open()
    await click(button('Draft / Outline'))
    await click(tick('proposal.md'))
    await click(button('Apply selected (1)'))

    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain('Replace proposal.md?')
    expect([...dialog.querySelectorAll('[data-line]')].map(line => line.textContent)).toEqual(['11Same line', '2−RemovedMy sentence', '2+AddedGenerated sentence'])
    expect(saves()).toEqual([])

    await click(button('Keep my file'))
    expect(saves()).toEqual([])
    await click(button('Apply selected (1)'))
    await click(button('Replace file'))
    expect(disk('proposal.md')).toBe('Same line\nGenerated sentence')
  })

  it('does not overwrite a file that changed after it was shown', async () => {
    const { disk, write } = backend({
      files: { 'proposal.md': 'My proposal' }, runs: ['draft'],
      events: { draft: drafted(['proposal.md', 'Generated proposal'], ['design.md', 'Generated design']) },
    })
    await open()
    await click(button('Draft / Outline'))
    await click(tick('proposal.md'))
    await click(button('Apply selected (2)'))
    write('proposal.md', 'Written by somebody else')
    await click(button('Replace file'))

    expect(disk('proposal.md')).toBe('Written by somebody else')
    expect(disk('design.md')).toBe('Generated design')
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('proposal.md changed')
    expect(text()).toContain('Saved design.md')
    // The new version is on screen now, to decide again.
    expect(text()).toContain('Written by somebody else')
  })

  it('keeps the ticks when another part of the page was open', async () => {
    backend({ runs: ['draft'], events: { draft: drafted(['proposal.md', 'Generated proposal'], ['design.md', 'Generated design']) } })
    const app = await open()
    await click(button('Draft / Outline'))
    await click(tick('design.md'))
    await click(button('Build'))
    await click(button('Draft / Outline'))
    expect([tick('proposal.md').checked, tick('design.md').checked]).toEqual([true, false])

    await app.unmount()
    await open()
    await click(button('Draft / Outline'))
    expect([tick('proposal.md').checked, tick('design.md').checked]).toEqual([true, false])
  })

  it('sends notes, decisions and answers, and keeps showing them after the draft run', async () => {
    const { starts } = backend({ runs: ['explore'], events: { explore: EXPLORED, draft: drafted(['design.md', 'Generated design']) } })
    const { host } = await open()
    await click(button('Add note'))
    await type(host.querySelector<HTMLInputElement>('input[placeholder="Constraint or observation"]')!, 'Works offline')
    await click(button('Save note'))
    await click(button('Confirm'))

    await click(button('Draft / Outline'))
    await click(button('Generate draft from notes'))
    const [{ mode, driver, prompt }] = starts()
    expect({ mode, driver }).toEqual({ mode: 'draft', driver: 'fake' })
    expect(prompt).toContain('Waiting list runs at 06:00: Once a day.')
    expect(prompt).toContain('Works offline')
    expect(prompt).toContain('Keep cancelled entries (confirmed): Needed for reporting.')
    expect(prompt).toContain('How late may a skipper cancel? Answer: 24 hours before')
    expect(tick('design.md').checked).toBe(true)

    await click(button('Explore'))
    for (const kept of ['Explored the berth constraints.', 'Waiting list runs at 06:00', 'Works offline', 'Keep cancelled entries', 'Confirmed', 'Answer: 24 hours before']) {
      expect(text()).toContain(kept)
    }
  })
})

it('says that no real agent is connected, and starts only the test driver', async () => {
  const { starts } = backend({ events: { explore: EXPLORED } })
  const { host } = await open()
  expect(host.querySelector('select')).toBeNull()
  expect(text()).toContain('Real coding agents are not connected yet')
  expect(text()).toContain('Local test driver')
  for (const name of ['Claude Code', 'Codex', 'ACP CLI', 'Custom CLI']) expect(text()).not.toContain(name)

  await click(button('Start test session'))
  expect(starts()).toMatchObject([{ mode: 'explore', driver: 'fake' }])

  await click(button('Build'))
  expect(host.querySelector('select[aria-label="Build agent driver"]')).toBeNull()
  await act(async () => { host.querySelector<HTMLInputElement>('input[value="gascity"]')!.click() })
  expect(text()).toContain('to Gas City')
})
