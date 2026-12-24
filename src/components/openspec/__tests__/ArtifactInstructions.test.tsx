// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { button, cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { ArtifactInstructions } from '../ArtifactInstructions'

afterEach(cleanupApps)
it('loads custom workflow instructions only on demand and scopes them to the change', async () => {
  const calls = mockCommands({ inspect_open_spec: () => JSON.stringify({ instruction: 'List the boundary cases.' }) })
  await renderApp(<ArtifactInstructions project="/repo" change="my-change" artifacts={['test-plan']} />)
  expect(calls.some(call => call.command === 'inspect_open_spec')).toBe(false)
  await click(button('Show workflow instructions'))
  await settle()
  expect(calls.find(call => call.command === 'inspect_open_spec')?.args).toEqual({ projectPath: '/repo', report: 'artifact:test-plan:my-change' })
  expect(document.body.textContent).toContain('List the boundary cases.')
  expect(document.body.textContent).not.toContain('artifact:test-plan')
})
