import { describe, expect, it } from 'vitest'
import { connectError, formatUnsavedDraftWarning } from './useSwitchProject'

describe('connectError', () => {
  it('explains Dolt connection errors with the current bd dolt start command', () => {
    expect(connectError('port_not_configured').message).toContain('bd dolt start')
    expect(connectError('port_not_configured').message).not.toContain('dolt-start')
    expect(connectError('server_not_running:3307').message).toBe(
      'The Dolt server is not running on port 3307. Start it with: bd dolt start',
    )
    expect(connectError('connection_failed:refused').message).toBe('Cannot connect to Dolt: refused')
  })

  it('preserves Error messages and plain strings', () => {
    expect(connectError(new Error('timeout')).message).toBe('timeout')
    expect(connectError('unexpected failure').message).toBe('unexpected failure')
    expect(connectError(null).message).toBe('Failed to connect to project')
  })
})

describe('formatUnsavedDraftWarning', () => {
  it('names the single unsaved issue with its title when known', () => {
    expect(formatUnsavedDraftWarning([{ id: 'harbor-4fd', title: 'Refund bank fee' }])).toBe(
      'Unsaved changes on harbor-4fd (Refund bank fee). They are kept as a draft on that issue. Switch project anyway?',
    )
  })

  it('falls back to the issue ID when the title is unavailable', () => {
    expect(formatUnsavedDraftWarning([{ id: 'harbor-4fd' }])).toBe(
      'Unsaved changes on harbor-4fd. They are kept as a draft on that issue. Switch project anyway?',
    )
  })

  it('lists up to three issues and summarizes any extras', () => {
    expect(formatUnsavedDraftWarning([
      { id: 'harbor-1', title: 'First' },
      { id: 'harbor-2', title: 'Second' },
      { id: 'harbor-3', title: 'Third' },
      { id: 'harbor-4', title: 'Fourth' },
    ])).toBe(
      'Unsaved changes on harbor-1 (First), harbor-2 (Second), harbor-3 (Third) and 1 more. They are kept as drafts on those issues. Switch project anyway?',
    )
  })
})
