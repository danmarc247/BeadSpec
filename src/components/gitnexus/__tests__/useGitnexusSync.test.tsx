// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, expect, it } from 'vitest'
import { cleanupApps, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { MarkdownView } from '../../markdown/MarkdownView'
import { useGitnexusSync } from '../useGitnexus'
import { PROJECT, gitnexusStatus } from './harness'

function Issue() {
  useGitnexusSync(PROJECT)
  return <MarkdownView source="Call lookupSymbols." project={PROJECT} />
}

afterEach(cleanupApps)

it('looks symbols in issue text up again only after the index changed', async () => {
  let status = gitnexusStatus({ state: 'not_indexed', indexed_at: null })
  const calls = mockCommands({
    get_gitnexus_status: () => status,
    lookup_symbols: ({ names }) => {
      if (!status.indexed_at) throw 'not indexed'
      return (names as string[]).map(name => ({ symbol: { id: name, name, kind: 'Function', file: 'src/ipc.ts' }, callers: 1, same_name_count: 1 }))
    },
  })
  const { host, client } = await renderApp(<Issue />)
  await settle()
  const lookups = () => calls.filter(call => call.command === 'lookup_symbols').length
  const checkStatus = async () => {
    await act(async () => client.invalidateQueries({ queryKey: ['gitnexus-status', PROJECT] }))
    await settle()
  }
  expect(lookups()).toBe(1)
  expect(host.querySelector('.symbol-mention')).toBeNull()

  await checkStatus()
  expect(lookups()).toBe(1)

  status = gitnexusStatus({ indexed_at: '2026-12-21T10:00:00.000Z' })
  await checkStatus()
  expect(lookups()).toBe(2)
  expect(host.querySelector('.symbol-mention')?.textContent).toBe('lookupSymbols')
})
