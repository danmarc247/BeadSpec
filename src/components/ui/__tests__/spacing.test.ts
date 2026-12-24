import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import stored from './spacingExceptions.json'

/**
 * Spacing outside the scale of docs-site/contributing/design-system.md, for each file of a view.
 * `counts` holds what was there when it was last written. It is a limit only for the files and folders
 * in `moved`, which use the tokens already. In the others a new exception is allowed until they are moved.
 *
 * To move a view: change it, add its file or folder to `moved`, and run
 * `UPDATE_SPACING=1 bunx vitest run src/components/ui/__tests__/spacing.test.ts`. That writes the counts
 * again. The count of a moved file never goes up this way.
 */
const LIST = 'src/components/ui/__tests__/spacingExceptions.json'

const ROOT = process.cwd()
const SCALE = new Set(['0', '0.5', '1', '2', '3', '4', '6', '8', '12', 'auto', 'full'])
const SPACING = /(?<![\w-])-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-(\d+(?:\.\d+)?(?![\w.%/-])|px(?![\w-])|\[[^\]]+\])/g
/** Tailwind's own corner of 4 pixels. The app has rounded-sm, -md, -lg and -xl. */
const PLAIN_CORNER = /(?<![\w-])rounded(?:-[trblse]{1,2})?(?=[\s'"`])/g

/** Only text in quotes can be a class: a comment or a sentence with "rounded" is none. */
const classesIn = (source: string) => source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g) ?? []

export function spacingOutsideScale(source: string): string[] {
  return classesIn(source).flatMap(text => [
    ...[...text.matchAll(SPACING)].filter(match => !SCALE.has(match[1])).map(match => match[0]),
    ...(text.match(PLAIN_CORNER) ?? []),
  ])
}

function sourceFiles(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && /\.tsx?$/.test(entry.name) && !entry.name.includes('.test.'))
    .map(entry => relative(ROOT, join(entry.parentPath, entry.name)).replace(/\\/g, '/'))
    // The shared parts may use 6, 10 and 20 pixels.
    .filter(path => !path.includes('__tests__') && !path.startsWith('src/components/ui/'))
    .sort()
}

const { moved, counts } = stored as { moved: string[]; counts: Record<string, number> }
const isMoved = (file: string) => moved.some(path => file === path || file.startsWith(`${path}/`))

describe('spacing of the views', () => {
  it('finds values outside the scale and plain corners', () => {
    expect(spacingOutsideScale(`<div className="px-5 py-2 gap-1.5 -mt-px rounded" />`)).toEqual(['px-5', 'gap-1.5', '-mt-px', 'rounded'])
    expect(spacingOutsideScale(`cn('hover:p-7', open && \`mt-[3px] rounded-t\`)`)).toEqual(['p-7', 'mt-[3px]', 'rounded-t'])
    expect(spacingOutsideScale(`'px-(--space-page-x) gap-2 p-0.5 mx-auto rounded-md top-5 max-w-5 grid-cols-5'`)).toEqual([])
    expect(spacingOutsideScale(`// a rounded corner, p-5\n/* p-5 */ const text = 'a well-rounded plan'`)).toEqual([])
  })

  const found = Object.fromEntries(
    sourceFiles('src/components').map(file => [file, spacingOutsideScale(readFileSync(join(ROOT, file), 'utf8'))] as const).filter(([, all]) => all.length > 0),
  )

  it('has no new exception in a view that uses the tokens', () => {
    const risen = Object.entries(found).filter(([file, all]) => isMoved(file) && all.length > (counts[file] ?? 0))
      .map(([file, all]) => `${file}: ${all.length} instead of ${counts[file] ?? 0} (${all.join(' ')})`)
    expect(risen, 'Use a variable such as gap-(--space-stack), see docs-site/contributing/design-system.md').toEqual([])
  })

  it.runIf(process.env.UPDATE_SPACING)('writes the counts again', () => {
    const next = Object.entries(found).map(([file, all]) => [file, isMoved(file) ? Math.min(all.length, counts[file] ?? 0) : all.length] as const)
      .filter(([, count]) => count > 0)
    writeFileSync(join(ROOT, LIST), `${JSON.stringify({ moved: [...moved].sort(), counts: Object.fromEntries(next) }, null, 2)}\n`)
  })
})
