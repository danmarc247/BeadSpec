import { describe, expect, it } from 'vitest'
import type { AgentRow, AttentionItem } from '../../../bindings'
import { AGENT_STATE, shownState, stuckBeads } from './tone'

const problem = (kind: AttentionItem['kind'], id: string): AttentionItem =>
  ({ kind, title: '', detail: null, bead: { id, title: null, status: null } as AttentionItem['bead'], at: null, target: null })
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
})
