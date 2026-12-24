import { describe, expect, it } from 'vitest'
import { shellCommand } from '../gas-city/shared/commands'
import { placeOf } from './place'

describe('placeOf', () => {
  it.each([
    ['/home/dev/code/harbor', { kind: 'local', where: 'on this computer', folder: '/home/dev/code/harbor' }],
    ['C:\\code\\harbor', { kind: 'local', where: 'on this computer', folder: 'C:\\code\\harbor' }],
    ['\\\\wsl.localhost\\Ubuntu\\home\\dev\\harbor', { kind: 'wsl', where: 'inside WSL (Ubuntu)', folder: '/home/dev/harbor' }],
    ['ssh://dev@build-box/srv/harbor', { kind: 'ssh', where: 'on dev@build-box', folder: '/srv/harbor' }],
  ])('says where the commands for %s run, and names the folder as it is called there', (project, place) => {
    expect(placeOf(project)).toEqual(place)
  })

  it('gives a folder that can be pasted into a command', () => {
    expect(shellCommand('openspec', 'init', placeOf('ssh://build-box/srv/my harbor').folder)).toBe("openspec init '/srv/my harbor'")
    expect(shellCommand('openspec', 'init', placeOf('C:\\my code\\harbor').folder)).toBe('openspec init "C:\\my code\\harbor"')
  })
})
