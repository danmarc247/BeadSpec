import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import project from './harbor/project.json'
import { generateChange, loadIssues, shiftTime } from './seed'

const root = join(import.meta.dirname, 'harbor')
const jsonl = readFileSync(join(root, 'issues.jsonl'), 'utf8')
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))

describe('sample project files', () => {
  const issues = loadIssues(jsonl, project, { now: Date.parse(project.referenceTime) })

  it('has a complete issue graph', () => {
    const ids = new Set(issues.map(issue => issue.id))
    expect(ids.size).toBe(issues.length)
    for (const edge of issues.flatMap(issue => issue.dependencies ?? [])) {
      expect(ids, `${edge.issue_id} depends on ${edge.depends_on_id}`).toContain(edge.depends_on_id)
    }
  })

  it('covers every priority and the common statuses', () => {
    expect(new Set(issues.map(issue => issue.priority))).toEqual(new Set([0, 1, 2, 3, 4]))
    expect([...new Set(issues.map(issue => issue.status))].sort()).toEqual(['blocked', 'closed', 'deferred', 'in_progress', 'open'])
    expect(issues.some(issue => issue.issue_type === 'decision' && issue.labels.includes('human') && issue.status === 'open')).toBe(true)
  })

  it('stays in the past of its reference time', () => {
    const times = issues.flatMap(issue => [issue.created_at, issue.updated_at, ...(issue.comments ?? []).map(c => c.created_at)])
    for (const time of [...times, ...Object.values(project.changeTimes)]) {
      expect(Date.parse(time)).toBeLessThan(Date.parse(project.referenceTime))
    }
  })

  it('has a time for every OpenSpec change', () => {
    const folders = files.flatMap(file => /^files\/openspec\/changes\/(?:archive\/)?([^/]+)\/proposal\.md$/.exec(file)?.[1] ?? [])
    expect(folders.sort()).toEqual(Object.keys(project.changeTimes).sort())
  })

  it('works on Windows', () => {
    for (const file of files) {
      expect(readFileSync(join(root, file), 'utf8'), file).not.toContain('\r')
      for (const part of file.split('/')) {
        expect(part).not.toMatch(/[<>:"\\|?*]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i)
      }
    }
  })
})

describe('loadIssues', () => {
  it('moves every time by the same distance', () => {
    const now = Date.parse('2026-07-01T12:00:00Z')
    expect(shiftTime(project.referenceTime, project, now)).toBe('2026-07-01T12:00:00Z')
    const closed = loadIssues(jsonl, project, { now }).find(issue => issue.id === 'harbor-9k2.1')!
    expect(closed).toMatchObject({ updated_at: '2026-07-01T08:00:00Z', closed_at: '2026-07-01T08:00:00Z' })
  })

  it('links generated issues to generated changes', () => {
    const now = Date.now()
    const all = loadIssues(jsonl, project, { now, extra: 10, changes: 2 })
    expect(all.length - loadIssues(jsonl, project, { now }).length).toBe(10)
    const labels = all.flatMap(issue => issue.labels)
    for (const i of [0, 1]) expect(labels).toContain(`openspec:${generateChange(i, project).name}`)
  })
})
