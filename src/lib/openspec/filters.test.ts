import { describe, expect, it } from 'vitest'
import { createRowIndex, DEFAULT_STATE, parseFilterState, toggleChoice, withSearch, withSort, withYesNo } from '../view-filters'
import { cycleRequirementFilter, requirementFilters, specSizeBucket, specsFilters } from './filters'
import { readChange, reviewItems } from './review'
import { summariseSpecs } from './specSearch'

const makeSpec = (id: string, requirements: number, changes: string[], archived = true) => {
  const body = Array.from({ length: requirements }, (_, i) =>
    `### Requirement: Rule ${i + 1}\n\nThe system SHALL enforce rule ${i + 1}.\n`,
  ).join('\n')
  return {
    id,
    file: archived ? { path: `openspec/specs/${id}/spec.md`, text: `# ${id}\n\n## Purpose\n\nCovers ${id}.\n\n## Requirements\n\n${body}`, hash: 'h1' } : null,
    changes,
  }
}

describe('specsFilters', () => {
  const summaries = summariseSpecs([
    makeSpec('berth-reservations', 0, ['add-berth-reservations'], false),
    makeSpec('notifications', 2, ['add-berth-reservations']),
    makeSpec('webhooks', 5, ['rotate-webhook-keys', 'audit-webhooks']),
    makeSpec('vessel-registry', 12, []),
  ])
  const index = createRowIndex(summaries, specsFilters)

  it('buckets requirement counts cleanly', () => {
    expect(summaries.map(specSizeBucket)).toEqual(['draft', '1-3', '4-10', '11+'])
  })

  it('searches spec names, purpose and requirement text', () => {
    const byName = index.filter(withSearch(DEFAULT_STATE, 'webhook'), 0)
    expect(byName.map(s => s.id)).toEqual(['webhooks'])

    const byRule = index.filter(withSearch(DEFAULT_STATE, 'rule 12'), 0)
    expect(byRule.map(s => s.id)).toEqual(['vessel-registry'])
  })

  it('filters by active changes and requirement size', () => {
    const active = index.filter(withYesNo(DEFAULT_STATE, 'active', true), 0)
    expect(active.map(s => s.id)).toEqual(['berth-reservations', 'notifications', 'webhooks'])

    const draft = index.filter(toggleChoice(DEFAULT_STATE, specsFilters, 'size', 'draft'), 0)
    expect(draft.map(s => s.id)).toEqual(['berth-reservations'])

    const large = index.filter(toggleChoice(DEFAULT_STATE, specsFilters, 'size', '11+'), 0)
    expect(large.map(s => s.id)).toEqual(['vessel-registry'])
  })

  it('sorts by name, requirement count and active change count', () => {
    expect(index.filter(withSort(DEFAULT_STATE, 'name'), 0).map(s => s.id))
      .toEqual(['berth-reservations', 'notifications', 'vessel-registry', 'webhooks'])
    expect(index.filter(withSort(DEFAULT_STATE, 'requirements'), 0).map(s => s.id))
      .toEqual(['vessel-registry', 'webhooks', 'notifications', 'berth-reservations'])
    expect(index.filter(withSort(DEFAULT_STATE, 'changes'), 0).map(s => s.id))
      .toEqual(['webhooks', 'berth-reservations', 'notifications', 'vessel-registry'])
  })
})

describe('requirementFilters', () => {
  const source = {
    change: 'test-change',
    is_archived: false,
    documents: [],
    capabilities: [
      {
        id: 'notifications',
        delta: {
          path: 'openspec/changes/test-change/specs/notifications/spec.md',
          hash: 'd1',
          text: [
            '## ADDED Requirements',
            '### Requirement: Berth change email',
            'The system SHALL email the skipper.',
            '## MODIFIED Requirements',
            '### Requirement: Email delivery',
            'The system SHALL send within 1 minute.',
            '## REMOVED Requirements',
            '### Requirement: Fax confirmation',
            '**Reason**: Retired.',
            '## RENAMED Requirements',
            '- FROM: `### Requirement: Old name`',
            '- TO: `### Requirement: New name`',
          ].join('\n\n'),
        },
        main: {
          path: 'openspec/specs/notifications/spec.md',
          hash: 'm1',
          text: [
            '## Requirements',
            '### Requirement: Email delivery',
            'The system SHALL send within 5 minutes.',
            '### Requirement: Fax confirmation',
            'The system SHALL send a fax.',
            '### Requirement: Old name',
            'The system SHALL keep old behavior.',
          ].join('\n\n'),
        },
      },
    ],
  }
  const change = readChange(source)
  const first = change.requirements[0]
  const second = change.requirements[1]
  const items = reviewItems(change, {
    accepted: {
      [first.key]: { hash: first.hash, text: first.requirement.text, at: 100 },
      [second.key]: { hash: 'outdated', text: second.requirement.text, at: 90 },
    },
    comments: [
      { id: 'c1', requirement: second.key, scenario: null, body: 'Check SLA', created_at: 110, resolved: false, anchor: null, batch_id: null },
    ],
    review_state: 'open',
    next_batch_id: 1,
    batches: [],
    artifact_snapshots: {},
  })
  const index = createRowIndex(items, requirementFilters)

  it('filters by review state, delta operation and comments while preserving document order', () => {
    const openOrChanged = index.filter(
      toggleChoice(toggleChoice(DEFAULT_STATE, requirementFilters, 'state', 'open'), requirementFilters, 'state', 'changed'),
      0,
    )
    expect(openOrChanged.map(i => i.requirement.name)).toEqual(['Email delivery', 'Fax confirmation', 'New name'])

    const renamed = index.filter(toggleChoice(DEFAULT_STATE, requirementFilters, 'operation', 'renamed'), 0)
    expect(renamed.map(i => i.requirement.name)).toEqual(['New name'])

    const commented = index.filter(withYesNo(DEFAULT_STATE, 'comments', true), 0)
    expect(commented.map(i => i.requirement.name)).toEqual(['Email delivery'])
  })

  it('cycles F shortcut through open -> commented -> all', () => {
    const start = parseFilterState(requirementFilters, undefined)
    const step1 = cycleRequirementFilter(start)
    expect(step1.choices.state).toEqual(['open', 'changed'])
    expect(step1.yesNo.comments).toBeUndefined()

    const step2 = cycleRequirementFilter(step1)
    expect(step2.choices.state).toBeUndefined()
    expect(step2.yesNo.comments).toBe(true)

    const step3 = cycleRequirementFilter(step2)
    expect(step3.choices.state).toBeUndefined()
    expect(step3.yesNo.comments).toBeUndefined()
  })
})
