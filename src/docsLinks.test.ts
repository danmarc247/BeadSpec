import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { expect, it } from 'vitest'

// The help opens these pages on GitHub, and VitePress builds the site from the same files. So a
// link has to be a path from the page to a file: GitHub reads `/guide/…` from the root of the
// repository, and does not add `.md`.

const pages = ['docs-site/guide', 'docs-site/contributing'].flatMap(folder =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map(path => `${folder}/${path.replace(/\\/g, '/')}`)
    .filter(path => path.endsWith('.md')))

/** Its links still start at the root. Take it out of here when they are changed. */
const NOT_YET = ['docs-site/guide/features/settings.md']

const textOf = (page: string) => readFileSync(page, 'utf8').split(/\r?\n/)
  .reduce<{ lines: string[]; fence: boolean }>(({ lines, fence }, line) => {
    const isFence = /^\s*(?:```|~~~)/.test(line)
    return { lines: isFence || fence ? lines : [...lines, line], fence: fence !== isFence }
  }, { lines: [], fence: false }).lines

/** The anchor of a heading on GitHub, and in VitePress. */
const slugs: Array<(heading: string) => string> = [
  heading => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-'),
  heading => heading.normalize('NFKD').replace(/[\u0300-\u036F]/g, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, '_$1').toLowerCase(),
]

function anchorsOf(page: string): Set<string> {
  const headings = textOf(page).flatMap(line => /^#{1,6}\s+(.+?)\s*#*$/.exec(line)?.[1] ?? [])
    .map(heading => heading.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, ''))
  const [onGitHub, onSite] = slugs.map(slug => {
    const seen = new Map<string, number>()
    return headings.map(heading => {
      const anchor = slug(heading)
      const count = seen.get(anchor) ?? 0
      seen.set(anchor, count + 1)
      return count === 0 ? anchor : `${anchor}-${count}`
    })
  })
  return new Set(onGitHub.filter(anchor => onSite.includes(anchor)))
}

function problemWith(page: string, link: string): string | null {
  const [path, anchor] = link.split('#')
  if (path.startsWith('/')) return 'starts at the root'
  const file = path === '' ? page : posix.join(posix.dirname(page), path)
  if (!/\.\w+$/.test(file)) return 'has no file extension'
  if (!existsSync(file)) return 'leads nowhere'
  return anchor === undefined || anchorsOf(file).has(anchor) ? null : 'has no such heading'
}

it('links and pictures of the documentation lead to a file, on GitHub and on the site', () => {
  const links = pages.filter(page => !NOT_YET.includes(page)).flatMap(page => [...textOf(page).join('\n').matchAll(/\]\(\s*([^)\s]+)[^)]*\)|(?:src|href)="([^"]+)"/g)]
    .map(match => ({ page, link: match[1] ?? match[2] }))
    .filter(({ link }) => !/^(?:https?|mailto):/.test(link)))
  expect(links.length).toBeGreaterThan(80)
  expect(links.filter(({ link }) => link.endsWith('.webp')).length).toBeGreaterThan(10)
  expect(links.flatMap(({ page, link }) => {
    const problem = problemWith(page, link)
    return problem ? [`${page}: ${link} ${problem}`] : []
  })).toEqual([])
})

it('finds a link that does not work', () => {
  const page = 'docs-site/guide/quick-start.md'
  expect(['/guide/installation', './installation', './gone.md', './installation.md#gone', './installation.md'].map(link => problemWith(page, link)))
    .toEqual(['starts at the root', 'has no file extension', 'leads nowhere', 'has no such heading', null])
})
