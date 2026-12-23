import { readdirSync, readFileSync } from 'node:fs'
import { sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface SourceFile { path: string; text: string }

/** Every non-test source file, with paths relative to src/ and forward slashes. */
export function appSources(): SourceFile[] {
  const root = fileURLToPath(new URL('../', import.meta.url))
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .map(path => path.split(sep).join('/'))
    .filter(path => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) && !path.startsWith('test/') && path !== 'bindings.ts')
    .map(path => ({ path, text: readFileSync(root + path, 'utf8') }))
}
