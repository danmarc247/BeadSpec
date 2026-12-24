// Entry of the browser demo (demo.html). The app calls Tauri while its modules load, so
// the fake backend goes in first and the untouched app entry is imported afterwards.
import { installDemo } from './install'
import { parseOptions } from './options'

try {
  const options = parseOptions(new URLSearchParams(window.location.search))
  installDemo(options)
  if (options.window === 'quick-capture') await import('../quick-capture')
  else if (options.window === 'design') (await import('./design/start')).startDesignPage(options)
  else await import('../main')
} catch (error) {
  document.getElementById('root')!.textContent = String(error)
  throw error
}
