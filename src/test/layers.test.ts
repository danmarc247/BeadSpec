import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(process.cwd(), 'src')
/** What every part of the interface builds on. It works without a certain view. */
const CORE = ['lib', 'stores', 'hooks', 'contexts', 'utils']

/** Known exceptions. Only remove lines here: move what is shared into a core folder instead. */
const EXCEPTIONS = [
  'hooks/useNeedsYou.ts -> components/gas-city/useGasCity',
  'lib/sessions/cass.ts -> components/setup/place',
]

it('core code does not depend on components', () => {
  const found = CORE.flatMap(folder => readdirSync(join(SRC, folder), { recursive: true, encoding: 'utf8' })
    .filter(name => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.includes('__tests__'))
    .flatMap(name => {
      const file = join(SRC, folder, name)
      return [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)]
        .map(match => relative(SRC, join(dirname(file), match[1])).split('\\').join('/'))
        .filter(target => target.startsWith('components/'))
        .map(target => `${folder}/${name.split('\\').join('/')} -> ${target}`)
    }))
  expect([...new Set(found)].sort()).toEqual(EXCEPTIONS)
})
