// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { cardContent, cardViewLabel, cardViews, nextCardView } from './cardViews'
import { changeNameProblem, suggestChangeName } from './changeName'
import { buildFeedbackPrompt, feedbackCount } from './feedback'
import { readChange, reviewItems } from './review'
import { reviewShortcut, usesKey } from './shortcuts'
import { summariseMerge } from './specMerge'
import { matchingRequirements, searchSpecs, summariseSpecs } from './specSearch'

describe('changeName', () => {
  it('suggests concise kebab-case names skipping filler words', () => {
    expect(suggestChangeName('Show the tide times on the berth map')).toBe('show-tide-times-on-berth')
    expect(suggestChangeName("Can't reserve Café berths!")).toBe('cant-reserve-cafe-berths')
    expect(suggestChangeName('123 the of')).toBe('')
  })

  it('validates format and duplicates', () => {
    expect(changeNameProblem('', [])).toBeNull()
    expect(changeNameProblem('show-tide-times', [])).toBeNull()
    expect(changeNameProblem('Show-Tide', [])).toContain('lowercase')
    expect(changeNameProblem('1-tide', [])).toContain('Start with a letter')
    expect(changeNameProblem('tide--times', [])).toContain('single hyphens')
    expect(changeNameProblem('show-tide-times', ['show-tide-times'])).toContain('already a change')
  })
})

describe('shortcuts', () => {
  const press = (key: string, extra: Partial<KeyboardEvent> = {}) => ({
    key, code: `Key${key.toUpperCase()}`, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, defaultPrevented: false, isComposing: false, ...extra,
  })

  it('recognizes single-key review shortcuts and ignores modified presses', () => {
    expect(reviewShortcut(press('j'))).toBe('next')
    expect(reviewShortcut(press('ArrowDown', { code: 'ArrowDown' }))).toBe('next')
    expect(reviewShortcut(press(' ', { code: 'Space' }))).toBe('accept')
    expect(reviewShortcut(press('z'))).toBe('undo')
    expect(reviewShortcut(press('f'))).toBe('filter')
    expect(reviewShortcut(press('a', { ctrlKey: true }))).toBeNull()
    expect(reviewShortcut(press('й', { code: 'KeyJ' }))).toBe('next')
  })

  it('respects elements that consume keys themselves', () => {
    const input = document.createElement('input')
    const button = document.createElement('button')
    const div = document.createElement('div')
    expect(usesKey(input, 'j')).toBe(true)
    expect(usesKey(button, ' ')).toBe(true)
    expect(usesKey(button, 'j')).toBe(false)
    expect(usesKey(div, 'a')).toBe(false)
  })
})

describe('cardViews and feedback', () => {
  const source = {
    change: 'update-mail',
    is_archived: false,
    documents: [],
    capabilities: [
      {
        id: 'notifications',
        delta: {
          path: 'openspec/changes/update-mail/specs/notifications/spec.md',
          hash: 'h1',
          text: [
            '## MODIFIED Requirements',
            '### Requirement: Email delivery',
            'The system SHALL send within 1 minute.',
            '## REMOVED Requirements',
            '### Requirement: Fax confirmation',
            '**Reason**: Retired.',
            '## RENAMED Requirements',
            '- FROM: `### Requirement: Old title`',
            '- TO: `### Requirement: New title`',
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
            '### Requirement: Old title',
            'The system SHALL keep old behavior.',
          ].join('\n\n'),
        },
      },
    ],
  }
  const change = readChange(source)
  const items = reviewItems(change, {
    accepted: {
      [change.requirements[0].key]: {
        hash: 'old-hash',
        text: '### Requirement: Email delivery\n\nThe system SHALL send within 2 minutes.\n',
        at: 100,
      },
    },
    comments: [
      { id: 'c1', requirement: change.requirements[0].key, scenario: null, body: 'Explain retries', created_at: 120, resolved: false, anchor: null, batch_id: null },
    ],
    review_state: 'open',
    next_batch_id: 1,
    batches: [],
    artifact_snapshots: {},
  })

  it('cycles views for changed, removed and renamed requirements', () => {
    const [modified, removed, renamed] = items
    expect(cardViews(modified)).toEqual(['accepted', 'main', 'text'])
    expect(nextCardView(modified, 'accepted')).toBe('main')
    expect(cardViewLabel('text', removed)).toBe('Reason only')

    expect(cardContent(modified, 'accepted').view.rule.some(line => line.side !== 'same')).toBe(true)
    expect(cardContent(removed, 'main').view.rule.some(line => line.side === 'removed')).toBe(true)
    expect(cardContent(renamed, 'text').note).toContain('Only the name changes')
  })

  it('builds a coding-agent feedback prompt with open comments', () => {
    expect(feedbackCount({ items })).toBe(1)
    const prompt = buildFeedbackPrompt({ change, items })
    expect(prompt).toContain('update-mail')
    expect(prompt).toContain('Explain retries')
    expect(prompt).toContain('openspec validate update-mail --strict')
  })
})

describe('specMerge and specSearch', () => {
  it('detects added, modified, renamed and removed requirements in archive previews', () => {
    const summary = summariseMerge({
      id: 'webhooks',
      before: [
        '# webhooks',
        '## Purpose',
        'Old purpose.',
        '## Requirements',
        '### Requirement: Signed requests',
        'Use SHA-1.',
        '### Requirement: Secret page',
        'Show once.',
        '### Requirement: Legacy hook',
        'Send XML.',
      ].join('\n\n'),
      after: [
        '# webhooks',
        '## Purpose',
        'New purpose.',
        '## Requirements',
        '### Requirement: Signed requests',
        'Use SHA-256.',
        '### Requirement: Key page',
        'Show once.',
        '### Requirement: Key expiry',
        'Expire after 1 year.',
      ].join('\n\n'),
    })
    expect(summary.isNew).toBe(false)
    expect(summary.purpose.length).toBeGreaterThan(0)
    expect(summary.requirements.map(r => [r.operation, r.name])).toEqual([
      ['modified', 'Signed requests'],
      ['renamed', 'Secret page → Key page'],
      ['added', 'Key expiry'],
      ['removed', 'Legacy hook'],
    ])
  })

  it('ranks name matches first and narrows matching requirements', () => {
    const specs = summariseSpecs([
      {
        id: 'notifications',
        file: {
          path: 'openspec/specs/notifications/spec.md',
          hash: '1',
          text: '# notifications\n\n## Requirements\n\n### Requirement: Email\n\nSend email.\n\n### Requirement: Webhook alert\n\nPost webhook.\n',
        },
        changes: [],
      },
      {
        id: 'webhooks',
        file: {
          path: 'openspec/specs/webhooks/spec.md',
          hash: '2',
          text: '# webhooks\n\n## Requirements\n\n### Requirement: Signed requests\n\nSign payloads.\n',
        },
        changes: [],
      },
    ])
    expect(searchSpecs(specs, 'webhook').map(s => s.id)).toEqual(['webhooks', 'notifications'])
    const narrowed = matchingRequirements(specs[0], 'email')
    expect(narrowed.isFiltered).toBe(true)
    expect(narrowed.requirements.map(r => r.name)).toEqual(['Email'])
  })
})
