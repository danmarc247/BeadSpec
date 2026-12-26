// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanUp, mockBackend, render } from '../test/render'
import { useIssueSearch } from './useIssueSearch'

afterEach(cleanUp)

it('removes old choices immediately and keeps them hidden until the new search answers', async () => {
  vi.useFakeTimers()
  const client = new QueryClient()
  const project = '/harbor'
  client.setQueryData(['search', project, 'dock'], [{ id: 'H-1' }])
  let answer!: () => void
  const pending = new Promise<void>(resolve => { answer = resolve })
  const search = vi.fn(async () => {
    await pending
    return [{ id: 'H-2' }]
  })
  mockBackend({ handlers: { search_tasks: search } })

  function Choices({ text }: { text: string }) {
    const { results, searching } = useIssueSearch(project, text)
    return <div aria-busy={searching}>{results.map(issue => issue.id)}</div>
  }
  const type = (text: string) => render(
    <QueryClientProvider client={client}><Choices text={text} /></QueryClientProvider>,
    { parts: false },
  )

  await type('dock')
  expect(document.body.textContent).toBe('H-1')
  await type('berth')
  expect(search).not.toHaveBeenCalled()
  expect(document.body.textContent).toBe('')
  await act(async () => { await vi.advanceTimersByTimeAsync(150) })
  expect(search).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toBe('')
  expect(document.querySelector('[aria-busy=true]')).not.toBeNull()
  await act(async () => {
    answer()
    await vi.advanceTimersByTimeAsync(10)
  })
  expect(document.body.textContent).toBe('H-2')
})
