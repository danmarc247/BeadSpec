import { describe, expect, it } from 'vitest'
import { statusLabel, statusesInUse } from './status'

describe('statusesInUse', () => {
  it('always offers the core statuses', () => {
    expect(statusesInUse([])).toEqual(['open', 'in_progress', 'blocked', 'closed'])
  })

  it('adds other Beads statuses in order and custom ones last', () => {
    expect(statusesInUse(['qa_testing', 'deferred', 'open', 'in_review'])).toEqual([
      'open', 'in_progress', 'blocked', 'deferred', 'closed', 'in_review', 'qa_testing',
    ])
  })
})

it('labels every word', () => {
  expect(statusLabel('waiting_for_qa')).toBe('Waiting For Qa')
})
