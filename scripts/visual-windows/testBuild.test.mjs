import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..', '..')
const read = path => readFileSync(join(root, path), 'utf8')
const app = JSON.parse(read('src-tauri/tauri.conf.json'))
const test = JSON.parse(read('src-tauri/tauri.visual-test.conf.json'))

describe('the Windows test build', () => {
  it('shares no data with an installed BeadSpec', () => {
    expect(test.identifier).toBe('com.beadsspec.visualtest')
    expect(test.identifier).not.toBe(app.identifier)
    expect(test.plugins.updater.endpoints).toEqual([])
  })

  it('opens the same windows as the app, but hidden and without taking the focus', () => {
    // Tauri replaces the whole list, so a window changed in tauri.conf.json must change here too.
    const [main, ...others] = test.app.windows
    const [appMain, ...appOthers] = app.app.windows
    expect(main).toEqual({ ...appMain, visible: false, focus: false, skipTaskbar: true })
    expect(others).toEqual(appOthers)
  })

  it('is what the workflow builds', () => {
    expect(read('.github/workflows/windows-visual-test.yml')).toContain('--config src-tauri/tauri.visual-test.conf.json')
  })
})
