import { build, type Rolldown } from 'vite'
import { expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))

// On Windows, Tauri puts its bridge into every frame, so the sample must not even know its name.
it('has no way to reach the backend', async () => {
  const result = await build({ root, configFile: 'vite.sample.config.ts', logLevel: 'silent', build: { write: false } })
  const files = ([result].flat() as Rolldown.RolldownOutput[]).flatMap(r => r.output)
  const code = files.flatMap(file => (file.type === 'chunk' ? [file.code] : []))

  expect(files.map(file => file.fileName)).toContain('sample.html')
  expect(code.some(text => text.includes('__SAMPLE_INTERNALS__'))).toBe(true)
  expect(code.filter(text => text.includes('__TAURI'))).toEqual([])
}, 120_000)
