import { describe, expect, it } from 'vitest'
import { connectError } from './useSwitchProject'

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
