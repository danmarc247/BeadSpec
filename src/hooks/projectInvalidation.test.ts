import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { invalidateChangedTasks, invalidateProjectData, refreshMentioned } from './projectInvalidation'
import { invalidateSpecs } from './useSpecReview'

describe('project reconciliation', () => {
  it('refreshes all Beads and OpenSpec caches and preserves another project and unrelated state', async () => {
    const client = new QueryClient()
    const families = [
      'tasks', 'ready', 'task', 'task-history', 'doltHistory', 'task-summaries', 'store-health',
      'dep-graph', 'epicSnapshot', 'epicChildren', 'progress', 'reviews',
      'openspec-change-summaries', 'openspec-beads-progress', 'openspec-progress',
      'openspec-changes', 'openspec-artifact', 'openspec-doc',
      'worker-findings', 'activity-feed', 'gitnexus-process-issues', 'search', 'breadcrumb-titles', 'needs-you', 'needs-you-replies', 'needs-you-waiting',
    ]
    for (const family of families) {
      client.setQueryData([family, '/one', 'issue'], 'cached')
      client.setQueryData([family, '/two', 'issue'], 'cached')
    }
    client.setQueryData(['ruflo-memory'], 'cached')
    await invalidateProjectData(client, '/one')
    for (const family of families) {
      expect(client.getQueryState([family, '/one', 'issue'])?.isInvalidated, family).toBe(true)
      expect(client.getQueryState([family, '/two', 'issue'])?.isInvalidated, family).toBe(false)
    }
    expect(client.getQueryState(['ruflo-memory'])?.isInvalidated).toBe(false)
  })

  it('invalidates only the changed per-task detail caches on tasks_changed', async () => {
    const client = new QueryClient()
    client.setQueryData(['task', '/one', 'B-1'], 'cached')
    client.setQueryData(['task', '/one', 'B-2'], 'cached')
    client.setQueryData(['task-history', '/one', 'B-1'], 'cached')
    client.setQueryData(['task-history', '/one', 'B-2'], 'cached')
    client.setQueryData(['tasks', '/one'], 'cached')
    client.setQueryData(['openspec-change-summaries', '/one'], 'cached')

    await invalidateChangedTasks(client, '/one', { ids: new Set(['B-1']), everything: false })

    expect(client.getQueryState(['task', '/one', 'B-1'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['task', '/one', 'B-2'])?.isInvalidated).toBe(false)
    expect(client.getQueryState(['task-history', '/one', 'B-1'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['task-history', '/one', 'B-2'])?.isInvalidated).toBe(false)
    expect(client.getQueryState(['tasks', '/one'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['openspec-change-summaries', '/one'])?.isInvalidated).toBe(true)
  })

  describe('issues that commits mention', () => {
    const mentioned = ['needs-you-mentioned', '/one']
    const orphans = ['merged-orphans', '/one']
    const reloads = (client: QueryClient) => [mentioned, orphans].map(key => client.getQueryState(key)?.isInvalidated)
    const listing = (id: string) => {
      const client = new QueryClient()
      client.setQueryData(mentioned, [{ issue_id: id, title: id }])
      client.setQueryData(orphans, [{ id, title: id }])
      return client
    }

    it('are not searched for again with every change of an issue', async () => {
      const client = listing('B-2')
      await invalidateProjectData(client, '/one')
      await invalidateChangedTasks(client, '/one', { ids: new Set(['B-1']), everything: false })
      expect(reloads(client)).toEqual([false, false])
    })

    it('are loaded again when one of them changed elsewhere', async () => {
      const client = listing('B-1')
      await invalidateChangedTasks(client, '/two', { ids: new Set(['B-1']), everything: false })
      expect(reloads(client)).toEqual([false, false])
      await invalidateChangedTasks(client, '/one', { ids: new Set(['B-1']), everything: false })
      expect(reloads(client)).toEqual([true, true])
    })

    it('are loaded again after a change made here', async () => {
      const client = listing('B-2')
      await refreshMentioned(client, '/one')
      expect(reloads(client)).toEqual([true, true])
    })
  })

  it('reloads every view of the OpenSpec files when one of them was edited', async () => {
    const client = new QueryClient()
    const families = ['spec-change', 'spec-coverage', 'openspec-artifact', 'openspec-doc']
    for (const family of families) for (const project of ['/one', '/two']) client.setQueryData([family, project, 'change'], 'cached')
    await invalidateSpecs(client, '/one')
    for (const family of families) {
      expect(client.getQueryState([family, '/one', 'change'])?.isInvalidated, family).toBe(true)
      expect(client.getQueryState([family, '/two', 'change'])?.isInvalidated, family).toBe(false)
    }
  })

  it('looks for linked code again when the issue changed, but not on every refresh', async () => {
    const client = new QueryClient()
    const key = (family: string, id: string) => [family, '/one', { kind: 'issue', id }]
    const keys = ['trace-commits', 'trace-pulls'].map(family => [key(family, 'B-1'), key(family, 'B-2')])
    for (const [own, other] of keys) {
      client.setQueryData(own, 'cached')
      client.setQueryData(other, 'cached')
    }
    // Live Mode does this every few seconds, and pull requests are read from GitHub.
    await invalidateProjectData(client, '/one')
    for (const [own] of keys) expect(client.getQueryState(own)?.isInvalidated).toBe(false)
    await invalidateChangedTasks(client, '/one', { ids: new Set(['B-1']), everything: false })
    for (const [own, other] of keys) {
      expect(client.getQueryState(own)?.isInvalidated).toBe(true)
      expect(client.getQueryState(other)?.isInvalidated).toBe(false)
    }
  })
})
