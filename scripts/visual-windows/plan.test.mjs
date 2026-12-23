import { describe, expect, it } from 'vitest'
import {
  IDENTIFIER, appDataFiles, appDataFolders, appEnvironment, newestVersion, readOptions, renderIndex, shotName, shotsFor, timestamp,
} from './plan.mjs'
import { SIZES, THEMES, VIEWS, unlistedViews } from './views.mjs'

describe('options', () => {
  it('needs either an executable or the demo', () => {
    expect(() => readOptions([])).toThrow(/either/)
    expect(() => readOptions(['--exe', 'a.exe', '--demo'])).toThrow(/either/)
    expect(readOptions(['--exe', 'a.exe'])).toMatchObject({ exe: 'a.exe', demo: false, scales: [1.5] })
  })

  it('accepts the separator that bun run passes on, and several scales', () => {
    expect(readOptions(['--', '--demo', '--scale', '1,1.25']).scales).toEqual([1, 1.25])
  })

  it.each(['0', 'big', '1,,2', '9'])('refuses the scale %s', scale => {
    expect(() => readOptions(['--demo', '--scale', scale])).toThrow(/--scale/)
  })
})

describe('images', () => {
  const plan = THEMES.flatMap(theme => shotsFor(theme, { views: VIEWS, sizes: SIZES, scales: [1, 1.5] }))
  const names = plan.map(shot => shotName({ ...shot, view: shot.view.id }))

  it('covers every view in both themes, at two sizes unless the window has a fixed one', () => {
    for (const view of VIEWS) {
      expect(plan.filter(shot => shot.view === view)).toHaveLength(2 * 2 * (view.size ? 1 : 2))
    }
  })

  it('gives every image its own name, without characters that Windows forbids', () => {
    expect(new Set(names).size).toBe(names.length)
    expect(names.filter(name => !/^[a-z0-9.-]+$/.test(name))).toEqual([])
    expect(names).toContain('all-dark-800x600-150.png')
    expect(timestamp(new Date('2026-12-23T09:05:00Z'))).toBe('2026-12-23T09-05-00')
  })

  it('reports a view in the navigation that has no entry', () => {
    expect(unlistedViews(['All', 'Progress', 'OpenSpec'])).toEqual(['Progress'])
  })
})

describe('isolation', () => {
  it('opens the debugging port on this machine only and stays off the desktop', () => {
    const env = appEnvironment({ Path: 'C:\\Windows' }, { port: 9001, profile: 'C:\\t\\profile', tools: 'C:\\t\\bin' })
    expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toContain('--remote-debugging-address=127.0.0.1')
    expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toContain('--remote-debugging-port=9001')
    expect(env.BEADSPEC_NO_DESKTOP_HOOKS).toBe('1')
    expect(env.WEBVIEW2_USER_DATA_FOLDER).toBe('C:\\t\\profile')
    // One PATH, spelled as Windows does: two would hide each other.
    expect(env.Path).toBe('C:\\t\\bin;C:\\Windows')
    expect(env.PATH).toBeUndefined()
    expect(env.USERPROFILE).toBeUndefined()
    expect(appEnvironment({ USERPROFILE: 'C:\\me' }, { port: 1, profile: 'p', home: 'C:\\t\\home' }).USERPROFILE).toBe('C:\\t\\home')
  })

  it('starts hidden, muted, and without the usual shortcut', () => {
    const files = appDataFiles({ theme: 'light' })
    expect(files['.window-state.json'].main.visible).toBe(false)
    expect(files['settings.json'].settings).toMatchObject({ theme: 'light', notificationPrefs: { globalMute: true } })
    expect(files['settings.json'].settings.quickCaptureShortcut).toMatch(/F24$/)
    expect(files['app.json']).toEqual({})
    expect(appDataFiles({ theme: 'dark', project: 'C:\\p' })['app.json']).toEqual({ 'last-active-project': 'C:\\p' })
  })

  it('only ever cleans the folders of the test identifier', () => {
    expect(appDataFolders({ APPDATA: 'C:\\a', LOCALAPPDATA: 'C:\\l' })).toEqual([`C:\\a\\${IDENTIFIER}`, `C:\\l\\${IDENTIFIER}`])
    expect(() => appDataFolders({ APPDATA: '', LOCALAPPDATA: 'C:\\l' })).toThrow(/APPDATA/)
  })
})

it('finds the newest Edge by number, not by text', () => {
  expect(newestVersion(['99.0.1.2', '159.0.4402.78', 'SetupMetrics', '159.0.4402.9'])).toBe('159.0.4402.78')
  expect(newestVersion(['SetupMetrics'])).toBeUndefined()
})

it('writes a report that lists each console error once', () => {
  const shot = { view: 'all', theme: 'dark', notes: [], errors: ['boom\n  at x'] }
  const report = renderIndex({
    title: 'Run', facts: { Browser: 'Edge' }, problems: ['Memory is not offered'],
    shots: [{ ...shot, name: 'a.png' }, { ...shot, name: 'b.png', notes: ['still loading'] }],
  })
  expect(report.match(/boom at x/g)).toHaveLength(1)
  expect(report).toContain('(2 images, first: a.png)')
  expect(report).toContain('![b.png](b.png)\n\nNote: still loading')
  expect(report).toContain('- Memory is not offered')
})
