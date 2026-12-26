/**
 * Curated community OpenSpec schemas (inspired by JiangWay/openspec-schemas, MIT)
 * and evidence-first `retrospective.md` template.
 */

export interface CommunitySchema {
  id: string
  name: string
  sourceRepo: string
  licence: string
  summary: string
  artifacts: ReadonlyArray<string>
  installCommand: string
  schemaYaml: string
}

export const RETROSPECTIVE_TEMPLATE = `# Retrospective

## What Shipped
- Summary of implemented behavior and commits

## Verification Evidence
- Automated tests run (unit, integration, E2E) and exact pass counts
- Manual checks completed (if any)

## Deviations from Design
- Any intentional changes made during implementation and why

## Follow-ups
- Remaining items filed as Beads issues or deferred to future changes
`

export const COMMUNITY_SCHEMAS: ReadonlyArray<CommunitySchema> = [
  {
    id: 'superpowers-bridge',
    name: 'Superpowers Bridge',
    sourceRepo: 'https://github.com/JiangWay/openspec-schemas',
    licence: 'MIT',
    summary:
      'Bridges OpenSpec artifact governance with brainstorming, TDD-via-subagents, code review, and an evidence-first retrospective artifact before archiving.',
    artifacts: ['proposal', 'design', 'specs', 'tasks', 'retrospective'],
    installCommand:
      'mkdir -p openspec/schemas/superpowers-bridge && openspec new change <name> --schema superpowers-bridge',
    schemaYaml: `name: superpowers-bridge
version: 1
description: OpenSpec governance + TDD execution + evidence-first retrospective
artifacts:
  - id: proposal
    generates: proposal.md
    description: Problem statement, scope, and success criteria
    requires: []
  - id: specs
    generates: specs/**/*.md
    description: Verifiable SHALL requirements and WHEN/THEN scenarios
    requires: [proposal]
  - id: design
    generates: design.md
    description: Architecture, invariants, and trade-offs
    requires: [specs]
  - id: tasks
    generates: tasks.md
    description: Ordered TDD implementation checklist
    requires: [design]
  - id: retrospective
    generates: retrospective.md
    description: Evidence-first summary of shipped work, test proof, and deviations before archive
    requires: [tasks]
`,
  },
]

export function hasRetrospectiveArtifact(
  documents: ReadonlyArray<{ path: string }>,
): boolean {
  return documents.some(doc => doc.path === 'retrospective.md' || doc.path.endsWith('/retrospective.md'))
}
