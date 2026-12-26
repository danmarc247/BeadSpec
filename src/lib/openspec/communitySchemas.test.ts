import { describe, expect, it } from 'vitest'
import {
  COMMUNITY_SCHEMAS,
  RETROSPECTIVE_TEMPLATE,
  hasRetrospectiveArtifact,
} from './communitySchemas'

describe('communitySchemas', () => {
  it('exposes the superpowers-bridge schema with an evidence-first retrospective artifact', () => {
    const sp = COMMUNITY_SCHEMAS.find(s => s.id === 'superpowers-bridge')
    expect(sp).toBeDefined()
    expect(sp!.artifacts).toContain('retrospective')
    expect(sp!.schemaYaml).toContain('id: retrospective')
    expect(RETROSPECTIVE_TEMPLATE).toContain('## Verification Evidence')
  })

  it('detects retrospective.md in change documents', () => {
    expect(hasRetrospectiveArtifact([{ path: 'proposal.md' }])).toBe(false)
    expect(hasRetrospectiveArtifact([{ path: 'proposal.md' }, { path: 'retrospective.md' }])).toBe(true)
  })
})
