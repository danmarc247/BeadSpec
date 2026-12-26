import { afterEach, expect, it, vi } from 'vitest'
import * as transport from '../ipcTransport'
import { commands } from './core'
import { getTaskSummaries } from './workspace'

afterEach(() => vi.restoreAllMocks())

const ids = Array.from({ length: 1025 }, (_, i) => `h-${i}`)

it('loads a large dependency graph in bounded batches without repeating IDs', async () => {
  vi.spyOn(transport, 'isWebCompanionBrowser').mockReturnValue(true)
  const lookup = vi.spyOn(commands, 'getTaskSummaries').mockImplementation(async (_, missing) => ({
    status: 'ok', data: { revision: 1, missing: [...missing], tasks: [] },
  }))
  const response = await getTaskSummaries('/harbor', [...ids, ids[0]])
  expect(lookup.mock.calls.map(([, batch]) => batch.length)).toEqual([512, 512, 1])
  expect(response.missing).toEqual(ids)
})

it('rejects a dependency graph that changed between requests', async () => {
  vi.spyOn(transport, 'isWebCompanionBrowser').mockReturnValue(true)
  let revision = 0
  vi.spyOn(commands, 'getTaskSummaries').mockImplementation(async () => ({
    status: 'ok', data: { revision: ++revision, missing: [], tasks: [] },
  }))
  await expect(getTaskSummaries('/harbor', ids)).rejects.toThrow('project changed')
})
