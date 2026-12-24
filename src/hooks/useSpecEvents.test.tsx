// @vitest-environment jsdom
import { act } from 'react'
import { emit } from '@tauri-apps/api/event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanUp, mockBackend, render, unmount } from '../test/render'
import { useSpecEvents } from './useSpecReview'

afterEach(cleanUp)

function Status({ project }: { project: string }) {
  return <span>{useSpecEvents(project)}</span>
}

async function start(project: string) {
  mockBackend()
  vi.useFakeTimers()
  const client = new QueryClient()
  const refresh = vi.spyOn(client, 'invalidateQueries')
  await render(<QueryClientProvider client={client}><Status project={project} /></QueryClientProvider>, { parts: false })
  return refresh
}

it('polls only for the project whose watch failed and stops on recovery', async () => {
  const refresh = await start('/one')
  const mode = (project: string, value: boolean) => act(async () => {
    await emit('openspec_watch_status', [project, value])
  })
  await mode('/two', true)
  vi.advanceTimersByTime(15_000)
  expect(refresh).not.toHaveBeenCalled()
  await mode('/one', true)
  expect(document.body.textContent).toContain('15 seconds')
  vi.advanceTimersByTime(15_000)
  await mode('/one', false)
  expect(document.body.textContent).toContain('Watching')
  vi.advanceTimersByTime(15_000)
  expect(refresh).toHaveBeenCalledTimes(1)
})

it('only checks SSH while the view is visible', async () => {
  const refresh = await start('ssh://dev/srv/project')
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  vi.advanceTimersByTime(15_000)
  expect(refresh).not.toHaveBeenCalled()
  hidden.mockRestore()
  document.dispatchEvent(new Event('visibilitychange'))
  vi.advanceTimersByTime(15_000)
  await unmount()
  vi.advanceTimersByTime(15_000)
  expect(refresh).toHaveBeenCalledTimes(2)
})
