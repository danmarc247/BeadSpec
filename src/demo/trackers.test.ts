import { describe, expect, it } from 'vitest'
import { REVIEWS } from './data'
import { loadChanges, loadTasks } from './sample'
import { TRACKERS, TRACKER_LINKS } from './trackers'

describe('tracker data of the demo', () => {
  const tasks = new Map(loadTasks(0, 0).map(task => [task.id, task]))
  const changes = new Map(loadChanges(0).map(({ info }) => [info.name, info]))

  it('contains every issue of the four trackers', () => {
    expect(TRACKER_LINKS).toHaveLength(Object.values(TRACKERS).reduce((sum, tracker) => sum + tracker.issues.length, 0))
    expect(new Set(TRACKER_LINKS.map(link => link.tracker))).toEqual(new Set(['linear', 'jira', 'github', 'gitlab']))
    expect(new Set(TRACKER_LINKS.map(link => link.sync))).toEqual(
      new Set(['in-sync', 'not-linked', 'changed-local', 'changed-both', 'closed-upstream']),
    )
  })

  it('links to issues and changes that the demo shows', () => {
    for (const { key, issue, bead, change } of TRACKER_LINKS) {
      expect(bead?.id ?? null, key).toBe(issue.bead)
      if (bead) expect(tasks.get(bead.id), key).toMatchObject({ title: bead.title, status: bead.status, updated_at: bead.updated_at })
      if (change) {
        expect(changes.get(change), key).toMatchObject({ is_archived: false })
        expect(tasks.get(bead!.id)!.labels, key).toContain(`openspec:${change}`)
      }
    }
  })

  it('uses the same pull requests as the reviews of the demo', () => {
    for (const review of REVIEWS.filter(entry => entry.pr)) {
      const link = TRACKER_LINKS.find(entry => entry.pullRequest?.number === Number(review.pr))
      expect(link, review.title).toMatchObject({ bead: { id: review.task_id }, pullRequest: { branch: review.branch } })
    }
  })
})
