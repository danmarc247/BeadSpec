// The app for the Learn page, on the sample project Harbor. vite.sample.config.ts builds it apart
// from the real app, without any way to reach the backend.
import { installDemo } from '../demo/install'
import { fail } from '../demo/ipc'
import { parseOptions } from '../demo/options'
import { readSampleOptions } from './options'
import { isolateStorage } from './storage'

try {
  const { role, theme, density, changes } = readSampleOptions(new URLSearchParams(window.location.search))
  isolateStorage(window, {
    'beadspec:module-settings': JSON.stringify(
      role === 'manager' ? { preset: 'pm', role, enableGitCodeViews: false } : { preset: 'developer', role },
    ),
  })
  // The steps of a frame would become steps of Back in the window around it.
  window.history.pushState = window.history.replaceState
  window.__BEADSPEC_SAMPLE__ = 'starting'
  const demo = installDemo(
    { ...parseOptions(new URLSearchParams({ ruflo: 'off' })), theme, density },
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
  window.dispatchEvent(new Event('beadspec-sample-ready'))
} catch (error) {
  console.error('The sample project could not start.', error)
  window.dispatchEvent(new Event('beadspec-sample-failed'))
}
