// The app for the Learn page, on the sample project Harbor. vite.sample.config.ts builds it apart
// from the real app, without any way to reach the backend.
import { installDemo } from '../demo/install'
import { fail } from '../demo/ipc'
import { parseOptions } from '../demo/options'
import { readSampleOptions } from './options'
import { isolateStorage } from './storage'

try {
  const { sample = 'harbor', role, theme, density, changes, tracker = 'off' } = readSampleOptions(new URLSearchParams(window.location.search))
  isolateStorage(window, {
    'beadspec:module-settings': JSON.stringify(
      role === 'manager'
        ? { preset: 'pm', role, enableGitCodeViews: false, ...(sample === 'zipbox' && { enableGasCity: false }) }
        : { preset: 'developer', role, ...(sample === 'zipbox' && { enableGasCity: false }) },
    ),
  })
  // The steps of a frame would become steps of Back in the window around it.
  window.history.pushState = window.history.replaceState
  window.__BEADSPEC_SAMPLE__ = 'starting'
  const demo = installDemo(
    {
      ...parseOptions(new URLSearchParams({
        sample,
        ruflo: 'off',
        tracker,
        ...(sample === 'zipbox' && { gascity: 'none', gitnexus: 'off' }),
      })),
      theme,
      density,
    },
    { 'plugin:opener|open_url': () => fail('Links do not open from the sample project') },
  )
  for (const { issue, status, assignee } of changes) {
    demo.project.setField(issue, 'status', status)
    if (assignee) demo.project.setField(issue, 'assignee', assignee)
  }
  await import('../main')
  // Loaded after the storage is in place, because the stores read it when they load.
  const { createSampleHandle } = await import('./handle')
  window.__BEADSPEC_SAMPLE__ = createSampleHandle(demo.project)
} catch (error) {
  console.error('The sample project could not start.', error)
  window.__BEADSPEC_SAMPLE__ = 'failed'
}
