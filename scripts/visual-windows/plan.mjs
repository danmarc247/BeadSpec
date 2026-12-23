// The parts of the visual test that need neither Windows nor the app.
import { parseArgs } from 'node:util'
import { win32 } from 'node:path'

/** Identifier of the test build, see src-tauri/tauri.visual-test.conf.json. */
export const IDENTIFIER = 'com.beadsspec.visualtest'
export const FOLDER = 'BeadSpecVisualTest'

export const HELP = `Usage: bun run visual:windows -- --exe <beadspec.exe> [options]
       bun run visual:windows -- --demo [options]

Photographs the real app on Windows, or the browser demo in Edge. Works on Windows and
from WSL. It never moves the mouse, types, or captures the screen.

  --exe <file>      Test executable (workflow "Windows visual test build")
  --demo            Photograph the browser demo in Edge instead of the app
  --out <folder>    Where the images go (default: build/visual-windows/<time>)
  --scale <list>    Display scaling, for example 1,1.25,1.5 (default: 1.5)
  --project <path>  Windows path of a project to open
  --home <path>     Windows folder that bd and git use as the home folder, to keep the
                    settings of the person using the machine out of the test
  --tools <path>    Windows folder with bd and other tools, added to the app's PATH
  --frame           Also capture the app's own window with its frame. The window appears
                    behind all others for about a second.
`

export function readOptions(args) {
  const { values } = parseArgs({
    args: args[0] === '--' ? args.slice(1) : args,
    options: {
      exe: { type: 'string' },
      demo: { type: 'boolean', default: false },
      out: { type: 'string' },
      scale: { type: 'string', default: '1.5' },
      project: { type: 'string' },
      home: { type: 'string' },
      tools: { type: 'string' },
      frame: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  const { scale, ...options } = values
  const scales = scale.split(',').map(Number)
  if (scales.some(value => !(value >= 0.5 && value <= 4))) {
    throw new Error(`--scale ${scale}: use numbers from 0.5 to 4, separated by commas`)
  }
  if (!options.help && Boolean(options.exe) === options.demo) throw new Error('Use either --exe <file> or --demo')
  return { ...options, scales }
}

/** For example 2026-12-23T09-05-00: sorts by time and is allowed in a Windows file name. */
export const timestamp = date => date.toISOString().slice(0, 19).replaceAll(':', '-')

export const shotName = ({ view, theme, size, scale }) =>
  `${view}-${theme}-${size.width}x${size.height}-${Math.round(scale * 100)}.png`

/** Every image of one theme, grouped so that the window is resized as rarely as possible. */
export function shotsFor(theme, { views, sizes, scales }) {
  return scales.flatMap(scale => [
    ...sizes.flatMap(size => views.filter(view => !view.size).map(view => ({ view, theme, size, scale }))),
    ...views.filter(view => view.size).map(view => ({ view, theme, size: view.size, scale })),
  ])
}

/** Environment of the app: a debugging port on this machine only, and nothing on the desktop. */
export function appEnvironment(env, { port, profile, home, tools }) {
  // Windows variable names ignore case, but a copied environment does not.
  const pathName = Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'PATH'
  return {
    ...env,
    ...(tools && { [pathName]: [tools, env[pathName]].filter(Boolean).join(win32.delimiter) }),
    ...(home && { HOME: home, USERPROFILE: home, GIT_CONFIG_NOSYSTEM: '1' }),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${port}`,
    WEBVIEW2_USER_DATA_FOLDER: profile,
    BEADSPEC_NO_DESKTOP_HOOKS: '1',
  }
}

/** Files in the app's data folder before it starts. */
export function appDataFiles({ theme, project }) {
  return {
    'settings.json': {
      settings: {
        theme,
        // Builds without BEADSPEC_NO_DESKTOP_HOOKS register this shortcut. No keyboard has F24.
        quickCaptureShortcut: 'CmdOrCtrl+Alt+Shift+F24',
        notificationPrefs: { assignment: false, unblock: false, comment: false, globalMute: true },
      },
    },
    'app.json': project ? { 'last-active-project': project } : {},
    // Without a saved state the window-state plugin shows the window and takes the focus.
    '.window-state.json': {
      main: {
        width: 800, height: 600, x: 60, y: 60, prev_x: 60, prev_y: 60,
        maximized: false, visible: false, decorated: true, fullscreen: false,
      },
    },
  }
}

/** Folders the app itself creates. They belong to the test identifier only. */
export const appDataFolders = env => [env.APPDATA, env.LOCALAPPDATA].map(base => {
  if (!base || !win32.isAbsolute(base)) throw new Error('APPDATA and LOCALAPPDATA must be set')
  return win32.join(base, IDENTIFIER)
})

/** The newest version folder that holds a program; Edge keeps one folder per version. */
export function newestVersion(names) {
  return names
    .filter(name => /^\d+(\.\d+)+$/.test(name))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1)
}

/** Report beside the images. `shots` hold: name, view, theme, notes, errors. */
export function renderIndex({ title, facts, shots, problems }) {
  const list = (items, none) => (items.length ? items.map(item => `- ${item}`).join('\n') : none)
  const views = [...new Set(shots.map(shot => shot.view))]
  const errors = new Map()
  for (const shot of shots) {
    for (const error of shot.errors) errors.set(error, [...(errors.get(error) ?? []), shot.name])
  }
  return [
    `# ${title}`,
    list(Object.entries(facts).map(([name, value]) => `${name}: ${value}`), ''),
    '## Problems',
    list(problems, 'None.'),
    '## Console errors',
    list([...errors].map(([error, names]) => `\`${error.replaceAll('`', "'").replace(/\s+/g, ' ')}\` (${names.length} images, first: ${names[0]})`), 'None.'),
    ...views.flatMap(view => [
      `## ${view}`,
      shots.filter(shot => shot.view === view).map(shot =>
        [`![${shot.name}](${shot.name})`, ...shot.notes.map(note => `Note: ${note}`)].join('\n\n')).join('\n\n'),
    ]),
  ].join('\n\n') + '\n'
}
