import { describe, expect, it } from 'vitest'
import { agentName, INSTALL, systemOf } from './cass'

describe('systemOf', () => {
  const place = (kind: 'local' | 'wsl' | 'ssh') => ({ kind, where: '', folder: '' })
  it('names the system on which CASS has to be installed', () => {
    expect(systemOf(place('local'), 'MacIntel')).toBe('mac')
    expect(systemOf(place('local'), 'Win32')).toBe('windows')
    expect(systemOf(place('local'), 'Linux x86_64')).toBe('linux')
    expect(systemOf(place('wsl'), 'Win32')).toBe('linux')
    expect(systemOf(place('ssh'), 'MacIntel')).toBe('linux')
  })
})

describe('the texts about CASS', () => {
  it('have a command for every system, and none that starts CASS without a command', () => {
    for (const commands of Object.values(INSTALL)) {
      expect(commands.length).toBeGreaterThan(0)
      for (const { command } of commands) expect(command.split('\n')).not.toContain('cass')
    }
  })

  it('name an agent as people do, and an unknown one as CASS does', () => {
    expect(['claude_code', 'claude-code', 'codex', 'new_agent'].map(agentName)).toEqual(['Claude Code', 'Claude Code', 'Codex', 'new_agent'])
  })
})
