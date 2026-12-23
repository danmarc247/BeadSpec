import { describe, expect, it } from 'vitest'
import type { ProjectMeta } from '../bindings'
import {
  isSshProject,
  isWslProject,
  mergeProjects,
  parseWslPath,
  projectBaseName,
  projectOriginTag,
} from './projectPath'

const meta = (project_path: string, name: string): ProjectMeta => ({
  project_path,
  project_id: name,
  name,
  prefix: name,
  compatible: true,
  schema_message: '',
})

describe('projectPath helpers', () => {
  it('parses all WSL UNC and URI path forms', () => {
    const inputs = [
      '\\\\wsl.localhost\\Ubuntu\\home\\alice\\harbor',
      '\\\\wsl$\\Ubuntu\\home\\alice\\harbor\\',
      '\\\\WSL.LOCALHOST\\Ubuntu\\home\\alice\\harbor',
      '//wsl.localhost/Ubuntu/home/alice/harbor',
      '//wsl$/Ubuntu/home/alice/harbor/',
      '\\\\?\\UNC\\wsl.localhost\\Ubuntu\\home\\alice\\harbor',
      '\\\\?\\UNC\\wsl$\\Ubuntu\\home\\alice\\harbor',
      'wsl://Ubuntu/home/alice/harbor',
    ]
    for (const raw of inputs) {
      expect(parseWslPath(raw)).toEqual({
        distro: 'Ubuntu',
        linuxPath: '/home/alice/harbor',
      })
      expect(isWslProject(raw)).toBe(true)
      expect(projectBaseName(raw)).toBe('harbor')
      expect(projectOriginTag(raw)).toBe('WSL · Ubuntu')
    }
  })

  it('ignores non-WSL paths and handles Windows/POSIX/SSH basenames', () => {
    expect(parseWslPath('C:\\Users\\alice\\harbor')).toBeNull()
    expect(parseWslPath('/home/alice/harbor')).toBeNull()
    expect(parseWslPath('ssh://box/srv/harbor')).toBeNull()
    expect(parseWslPath('\\\\fileserver\\share\\harbor')).toBeNull()
    expect(parseWslPath('\\\\wsl.localhost')).toBeNull()
    expect(parseWslPath('\\\\wsl.localhost\\..\\etc\\passwd')).toBeNull()
    expect(parseWslPath('\\\\wsl.localhost\\.\\home\\alice')).toBeNull()
    expect(parseWslPath('\\\\wsl.localhost\\Ubuntu;id\\home\\alice')).toBeNull()
    expect(parseWslPath('\\\\wsl.localhost\\Ubuntu.\\home\\alice')).toBeNull()

    expect(isWslProject('C:\\Users\\alice\\harbor')).toBe(false)
    expect(isSshProject('ssh://box/srv/harbor')).toBe(true)

    expect(projectBaseName('C:\\Users\\alice\\harbor\\')).toBe('harbor')
    expect(projectBaseName('/home/alice/harbor/')).toBe('harbor')
    expect(projectBaseName('ssh://box/srv/harbor')).toBe('harbor')
    expect(projectBaseName('\\\\wsl.localhost\\Ubuntu')).toBe('Ubuntu')

    expect(projectOriginTag('ssh://box/srv/harbor')).toBe('SSH')
    expect(projectOriginTag('/home/alice/harbor')).toBeNull()
  })

  it('deduplicates merged discovered and saved projects by project_path', () => {
    const discovered = [
      meta('\\\\wsl.localhost\\Ubuntu\\home\\alice\\harbor', 'harbor'),
      meta('C:\\Users\\alice\\Projects\\tidepool', 'tidepool'),
    ]
    const saved = [
      meta('\\\\wsl.localhost\\Ubuntu\\home\\alice\\harbor', 'harbor-old'),
      meta('ssh://box/srv/lighthouse', 'lighthouse'),
    ]
    const merged = mergeProjects(discovered, saved)
    expect(merged.map(p => p.project_path)).toEqual([
      '\\\\wsl.localhost\\Ubuntu\\home\\alice\\harbor',
      'C:\\Users\\alice\\Projects\\tidepool',
      'ssh://box/srv/lighthouse',
    ])
    expect(merged[0].name).toBe('harbor')
  })
})
