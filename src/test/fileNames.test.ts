import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// Windows and macOS ignore case in file names, so './Foo' and './foo' are one import there.
it('has no two modules whose names differ only in case', () => {
  const src = fileURLToPath(new URL('../', import.meta.url))
  const modules = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter(path => /\.tsx?$/.test(path))
    .map(path => path.replace(/\.tsx?$/, ''))
  const seen = new Map<string, string>()
  const collisions: string[][] = []
  for (const path of modules) {
    const other = seen.get(path.toLowerCase())
    if (other) collisions.push([other, path])
    seen.set(path.toLowerCase(), path)
  }
  expect(modules.length).toBeGreaterThan(100)
  expect(collisions).toEqual([])
})
