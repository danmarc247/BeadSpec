import { describe, expect, it } from 'vitest'
import { parseOptions } from './options'
import { DemoProject } from './project'
import { loadChanges, loadTasks } from './sample'
import { readSampleOptions, sampleAddress } from '../sample/options'

describe('sample projects', () => {
  it('loads ZipBox as a small, self-contained archive utility project', () => {
    const tasks = loadTasks(0, 0, 'zipbox')
    expect(tasks).toHaveLength(6)
    expect(tasks.map(task => task.id)).toEqual(['zip-101', 'zip-102', 'zip-103', 'zip-104', 'zip-105', 'zip-106'])

    const changes = loadChanges(0, 'zipbox')
    expect(changes).toHaveLength(2)
    expect(changes.find(c => !c.info.is_archived)?.info.name).toBe('add-password-protection')
    expect(changes.find(c => c.info.is_archived)?.info.slug).toBe('skip-hidden-files')

    const project = new DemoProject({ ...parseOptions(new URLSearchParams('sample=zipbox')) })
    expect(project.tasks.size).toBe(6)
    expect(project.get('zip-104').dependencies).toEqual(['zip-103'])
    expect(project.get('zip-103').dependents).toEqual(['zip-104'])
  })

  it('keeps Harbor as the default sample and round-trips sample options in the URL', () => {
    expect(parseOptions(new URLSearchParams()).sample).toBe('harbor')
    expect(loadTasks(0, 0).length).toBeGreaterThan(10)

    const url = sampleAddress({ sample: 'zipbox', role: 'developer', theme: 'dark', density: 'default', changes: [] })
    const parsed = readSampleOptions(new URLSearchParams(url.split('?')[1]))
    expect(parsed.sample).toBe('zipbox')

    const defaultUrl = sampleAddress({ role: 'developer', theme: 'dark', density: 'default', changes: [] })
    expect(readSampleOptions(new URLSearchParams(defaultUrl.split('?')[1])).sample).toBe('harbor')
  })
})
