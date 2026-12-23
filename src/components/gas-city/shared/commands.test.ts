import { describe, expect, it } from 'vitest'
import { gcCommand, hostOf, isInWsl, quoteArg } from './commands'

describe('commands to copy', () => {
  it('leaves plain arguments alone and quotes the rest', () => {
    expect(quoteArg('/work/demo-city')).toBe('/work/demo-city')
    expect(quoteArg('/work/my city')).toBe("'/work/my city'")
    expect(quoteArg("it's")).toBe("'it'\\''s'")
    expect(quoteArg('a; rm -rf b')).toBe("'a; rm -rf b'")
    expect(quoteArg('C:\\Users\\Me\\city')).toBe('"C:\\Users\\Me\\city"')
    expect(quoteArg('')).toBe("''")
    // Names come from packs and other computers. Double quotes would run this.
    expect(quoteArg('\\$(id)')).toBe("'\\$(id)'")
    expect(quoteArg('C:\\a"; id; "')).toBe("'C:\\a\"; id; \"'")
  })

  it('names the city, without the SSH part of a remote address', () => {
    expect(gcCommand('/work/demo-city', 'session', 'attach', 'dc-1')).toBe('gc --city /work/demo-city session attach dc-1')
    expect(gcCommand('ssh://dev@host:2222/srv/my city', 'status')).toBe("gc --city '/srv/my city' status")
    expect(hostOf('ssh://dev@host:2222/srv/city')).toBe('dev@host:2222')
    expect(hostOf('/work/demo-city')).toBeNull()
  })

  it.each([
    ['\\\\wsl.localhost\\Ubuntu\\srv\\shop', true],
    ['\\\\wsl$\\Ubuntu\\srv\\shop', true],
    ['\\\\?\\UNC\\wsl.localhost\\Ubuntu\\srv\\shop', true],
    ['\\\\server\\share\\shop', false],
    ['C:\\work\\shop', false],
    ['/srv/wsl$/shop', false],
  ])('knows whether %s is inside WSL', (path, inside) => {
    expect(isInWsl(path)).toBe(inside)
  })
})
