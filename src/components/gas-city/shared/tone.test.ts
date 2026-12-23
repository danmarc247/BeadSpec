import { describe, expect, it } from 'vitest'
import type { AgentRow, AttentionItem } from '../../../bindings'
import { AGENT_STATE, shownState, stuckBeads } from './tone'

const problem = (kind: AttentionItem['kind'], id: string, target: string | null = null): AttentionItem =>
  ({ kind, title: '', detail: null, bead: { id, title: null, status: null } as AttentionItem['bead'], at: null, target, worker: null })
const agent = (state: AgentRow['state'], bead: string | null) =>
  ({ state, session: bead ? { active_bead: { id: bead } } : null }) as Pick<AgentRow, 'state' | 'session'>

describe('how the state of an agent looks', () => {
  it('is amber only for a stuck agent', () => {
    const amber = Object.entries(AGENT_STATE).filter(([, { tone }]) => tone === 'warning').map(([state]) => state)
    expect(amber).toEqual(['stuck'])
    expect(AGENT_STATE.idle.tone).toBe('neutral')
    expect(AGENT_STATE.suspended).toMatchObject({ label: 'Paused', tone: 'neutral' })
  })

  it('calls an agent stuck when it does nothing with the bead it claimed', () => {
    const stuck = stuckBeads([problem('claim', 'b-1'), problem('run', 'b-2')])
    expect(shownState(agent('working', 'b-1'), stuck)).toBe('stuck')
    expect(shownState(agent('working', 'b-2'), stuck)).toBe('working')
    expect(shownState(agent('idle', null), stuck)).toBe('idle')
  })

  it('calls the session stuck that has not claimed its bead', () => {
    const stuck = stuckBeads([problem('worker', 'b-1', 's-1'), problem('run', 'b-2', 's-2')])
    const session = (id: string) => ({ state: 'idle', session: { id, active_bead: null } }) as Pick<AgentRow, 'state' | 'session'>
    expect(shownState(session('s-1'), stuck)).toBe('stuck')
    expect(shownState(session('s-2'), stuck)).toBe('idle')
    expect(shownState({ ...session('s-1'), state: 'stopped' }, stuck)).toBe('stopped')
  })
})
