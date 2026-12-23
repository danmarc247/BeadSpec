import { describe, expect, it } from 'vitest'
import { build, type Rolldown } from 'vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))

// Runs the real production config (vite.config.ts) without writing dist/.
describe('production build', () => {
  it('contains nothing from the demo', async () => {
    const result = await build({ root, logLevel: 'silent', build: { write: false } })
    const files = ([result].flat() as Rolldown.RolldownOutput[]).flatMap(r => r.output)
    const modules = files.flatMap(file => (file.type === 'chunk' ? file.moduleIds : []))

    // Guards against an empty or renamed build making the checks below pass by accident.
    expect(files.map(f => f.fileName)).toEqual(expect.arrayContaining(['index.html', 'quick-capture.html']))
    expect(modules.some(id => id.endsWith('/src/main.tsx'))).toBe(true)

    expect(files.map(f => f.fileName).filter(name => /demo/i.test(name))).toEqual([])
    expect(modules.filter(id => id.includes('/src/demo/') || id.includes('@tauri-apps/api/mocks'))).toEqual([])
  }, 120_000)
})
