import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import project from './harbor/project.json'
import dataset from './harbor/trackers.json'
import { loadIssues } from './seed'
import { TRACKER_IDS, issueKey, loadTrackers, syncState, trackerLinks, type SyncState, type TrackerData } from './trackers'

const root = join(import.meta.dirname, 'harbor')
const text = readFileSync(join(root, 'trackers.json'), 'utf8')
const now = Date.parse(project.referenceTime)
const beads = loadIssues(readFileSync(join(root, 'issues.jsonl'), 'utf8'), project, { now })
const changes = readdirSync(join(root, 'files/openspec/changes'), { withFileTypes: true })
  .filter(entry => entry.isDirectory() && entry.name !== 'archive').map(entry => entry.name)
const { people, trackers }: TrackerData = loadTrackers(dataset, project, now)
const all = TRACKER_IDS.flatMap(id => trackers[id].issues.map(issue => ({ id, tracker: trackers[id], issue })))

describe('Harbor tracker data', () => {
  it('only uses addresses that can never exist', () => {
    const hosts = [...text.matchAll(/(?:https?:\/\/|@)([\w.-]+)/g)].map(match => match[1])
    expect(hosts.length).toBeGreaterThan(0)
    for (const host of hosts) expect(host).toMatch(/\.example$/)
  })

  it('refers to existing people, states, beads and changes', () => {
    for (const { id, tracker, issue } of all) {
      const key = issueKey(id, tracker, issue)
      expect(tracker.states.map(state => state.name), key).toContain(issue.state)
      for (const name of [issue.assignee, ...(issue.comments ?? []).map(comment => comment.author)]) {
        if (name) expect(Object.keys(people), key).toContain(name)
      }
      if (issue.change) expect(changes, key).toContain(issue.change)
      if (!issue.bead) continue
      const bead = beads.find(row => row.id === issue.bead)
      expect(bead, key).toBeDefined()
      const change = bead!.labels.find(label => label.startsWith('openspec:') && label !== 'openspec:paused')?.slice(9)
      expect(issue.change, key).toBe(change ?? null)
    }
  })

  it('links a bead to one tracker only, because bd stores a single link', () => {
    const linked = all.flatMap(({ issue }) => issue.bead ?? [])
    expect(new Set(linked).size).toBe(linked.length)
  })

  it('has unique numbers for issues and pull requests', () => {
    for (const id of TRACKER_IDS) {
      const numbers = trackers[id].issues.map(issue => issue.number)
      expect(new Set(numbers).size).toBe(numbers.length)
    }
    const github = [
      ...trackers.github.issues.map(issue => issue.number),
      ...all.filter(({ id }) => id !== 'gitlab').flatMap(({ issue }) => issue.pullRequest?.number ?? []),
    ]
    expect(new Set(github).size).toBe(github.length)
  })

  it('has plausible times', () => {
    for (const { id, tracker, issue } of all) {
      const key = issueKey(id, tracker, issue)
      const times = [issue.createdAt, issue.updatedAt, ...(issue.comments ?? []).map(comment => comment.createdAt)]
      for (const time of [...times, tracker.lastSync]) expect(Date.parse(time), key).toBeLessThan(now)
      expect(Math.max(...times.map(time => Date.parse(time))), key).toBe(Date.parse(issue.updatedAt))
      expect(Boolean(issue.closedAt), key).toBe(tracker.states.find(state => state.name === issue.state)!.status === 'closed')
    }
  })

  it('agrees with the bead where nothing changed since the last sync', () => {
    for (const link of trackerLinks(trackers, beads).filter(row => row.sync === 'in-sync')) {
      expect(link.issue, link.key).toMatchObject({ title: link.bead!.title, priority: link.bead!.priority })
      expect(link.status, link.key).toBe(link.bead!.status)
    }
  })

  it.each(TRACKER_IDS)('covers the difficult cases in %s', id => {
    const { issues } = trackers[id]
    const states = trackerLinks(trackers, beads).filter(row => row.tracker === id).map(row => row.sync)
    const needed: SyncState[] = ['in-sync', 'not-linked', 'closed-upstream', 'changed-both']
    expect(states).toEqual(expect.arrayContaining(needed))
    expect(issues.some(issue => issue.assignee === null)).toBe(true)
    // eslint-disable-next-line no-control-regex
    expect(issues.some(issue => issue.title.length > 70 && /[^\x00-\x7f]/.test(issue.title))).toBe(true)
    expect(issues.some(issue => issue.comments?.length)).toBe(true)
    expect(issues.some(issue => issue.pullRequest)).toBe(true)
    expect(issues.some(issue => issue.change) || id === 'github').toBe(true)
  })
})

describe('syncState', () => {
  const lastSync = '2026-01-01T12:00:00Z'
  const before = '2026-01-01T11:00:00Z'
  const after = '2026-01-01T13:00:00Z'
  it.each<[string, string, string, string, SyncState]>([
    ['open', before, 'open', before, 'in-sync'],
    ['open', after, 'open', before, 'changed-upstream'],
    ['open', before, 'open', after, 'changed-local'],
    ['open', after, 'open', after, 'changed-both'],
    ['closed', after, 'open', before, 'closed-upstream'],
    ['closed', after, 'open', after, 'changed-both'],
    ['closed', after, 'closed', before, 'changed-upstream'],
  ])('upstream %s %s, bead %s %s: %s', (upstream, upstreamTime, local, localTime, expected) => {
    expect(syncState({ status: upstream, updatedAt: upstreamTime }, { status: local, updated_at: localTime }, lastSync)).toBe(expected)
  })
  it('knows an issue without a bead', () => {
    expect(syncState({ status: 'open', updatedAt: before }, undefined, lastSync)).toBe('not-linked')
  })
})
