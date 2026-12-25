import { beforeAll, describe, expect, it, vi } from 'vitest'
import { build, type Rolldown } from 'vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))

/** Kilobytes of JavaScript that every start loads. Load what a start does not show on demand before raising this. */
const FIRST_LOAD_LIMIT = 990

// Runs the real production config (vite.config.ts) without writing dist/.
describe('production build', () => {
  let files: Rolldown.RolldownOutput['output'][number][]
  let chunks: Rolldown.OutputChunk[]
  beforeAll(async () => {
    // Vitest sets this to `test`, which would put the development version of React in.
    vi.stubEnv('NODE_ENV', 'production')
    const result = await build({ root, logLevel: 'silent', build: { write: false } }).finally(() => vi.unstubAllEnvs())
    files = ([result].flat() as Rolldown.RolldownOutput[]).flatMap(r => r.output)
    chunks = files.filter(file => file.type === 'chunk')
  }, 120_000)

  it('contains nothing from the demo', () => {
    const modules = chunks.flatMap(chunk => chunk.moduleIds)

    // Guards against an empty or renamed build making the checks below pass by accident.
    expect(files.map(f => f.fileName)).toEqual(expect.arrayContaining(['index.html', 'quick-capture.html']))
    expect(modules.some(id => id.endsWith('/src/main.tsx'))).toBe(true)

    // A content hash can itself contain “demo”. Check the asset name and all module paths.
    const assetNames = files.map(f => f.fileName.replace(/-[a-zA-Z0-9_-]{8}(?=\.[^.]+$)/, ''))
    expect(assetNames.filter(name => /demo/i.test(name))).toEqual([])
    expect(modules.filter(id => /\/src\/demo\/|\/test-data\/|@tauri-apps\/api\/mocks/.test(id))).toEqual([])
  })

  it('keeps the first load small', () => {
    const byName = new Map(chunks.map(chunk => [chunk.fileName, chunk]))
    const first = new Set<Rolldown.OutputChunk>()
    const add = (chunk: Rolldown.OutputChunk) => {
      if (first.has(chunk)) return
      first.add(chunk)
      chunk.imports.forEach(name => add(byName.get(name)!))
    }
    add(chunks.find(chunk => chunk.moduleIds.some(id => id.endsWith('/src/main.tsx')))!)

    const kilobytes = [...first].reduce((sum, chunk) => sum + chunk.code.length, 0) / 1000
    expect(first.size).toBeLessThanOrEqual(3)
    expect(kilobytes).toBeGreaterThan(300)
    expect(kilobytes).toBeLessThan(FIRST_LOAD_LIMIT)

    // Help prose and toolFacts must stay out of the startup bundle (loaded on demand with HelpSheet).
    const firstModules = [...first].flatMap(chunk => chunk.moduleIds)
    expect(firstModules.filter(id => /\/src\/lib\/(help\/content|toolFacts)\//.test(id))).toEqual([])
  })
})
