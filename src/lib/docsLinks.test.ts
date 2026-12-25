import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { checkDocsLinks } from '../../scripts/check-docs-links.mjs'

const REPO_ROOT = resolve(import.meta.dirname, '../..')
const SCRIPT_PATH = join(REPO_ROOT, 'scripts/check-docs-links.mjs')

const tempDirs: string[] = []

function makeFixtureRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'beadspec-docs-links-'))
  tempDirs.push(dir)
  return dir
}

function writeFixture(root: string, relPath: string, content: string): void {
  const full = join(root, relPath)
  mkdirSync(resolve(full, '..'), { recursive: true })
  writeFileSync(full, content, 'utf8')
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('documentation link and image checker', () => {
  it('passes with zero broken links or missing images across README.md, docs/, and docs-site/', () => {
    const report = checkDocsLinks({ rootDir: REPO_ROOT })
    expect(report.filesChecked).toBeGreaterThan(40)
    expect(report.linksChecked).toBeGreaterThan(150)
    expect(report.errors).toEqual([])
  })

  it('exits with code 0 when run as a CLI against the repository', () => {
    const output = execFileSync(process.execPath, [SCRIPT_PATH, REPO_ROOT], { encoding: 'utf8' })
    expect(output).toContain('Docs link check passed:')
  })

  it('fails when links, images, heading anchors, or VitePress sidebar entries are broken', () => {
    const root = makeFixtureRoot()

    writeFixture(root, 'README.md', [
      '# Project',
      '',
      'See [missing page](docs-site/guide/does-not-exist.md).',
      '![Broken shot](docs-site/public/screenshots/missing.webp)',
      '<img src="docs-site/public/missing-logo.png" alt="logo">',
      '',
      '```md',
      '[ignored inside fence](does-not-exist.md)',
      '![ignored image](missing.png)',
      '```',
      '',
      'Inline code `[ignored](also-missing.md)` should not be flagged.',
    ].join('\n'))

    writeFixture(root, 'docs/notes.md', [
      '# Notes',
      '',
      'Bad [relative link](./missing-note.md) and bad [anchor](#no-such-heading).',
    ].join('\n'))

    writeFixture(root, 'docs-site/guide/real.md', [
      '# Real Page',
      '',
      '## Valid Section',
      '',
      'Valid link to [section](#valid-section).',
      'Broken [cross-file anchor](./real.md#missing-section).',
    ].join('\n'))

    writeFixture(root, 'docs-site/.vitepress/config.ts', [
      'export default {',
      "  base: '/BeadSpecPlus/',",
      '  themeConfig: {',
      "    logo: '/missing-site-logo.png',",
      '    sidebar: [',
      "      { text: 'Real', link: '/guide/real' },",
      "      { text: 'Ghost', link: '/guide/ghost-page' },",
      '    ],',
      '  },',
      '}',
    ].join('\n'))

    const report = checkDocsLinks({ rootDir: root })
    const targets = report.errors.map(e => `${e.file}:${e.target}`)

    expect(targets).toEqual(expect.arrayContaining([
      'README.md:docs-site/guide/does-not-exist.md',
      'README.md:docs-site/public/screenshots/missing.webp',
      'README.md:docs-site/public/missing-logo.png',
      'docs/notes.md:./missing-note.md',
      'docs/notes.md:#no-such-heading',
      'docs-site/guide/real.md:./real.md#missing-section',
      'docs-site/.vitepress/config.ts:/missing-site-logo.png',
      'docs-site/.vitepress/config.ts:/guide/ghost-page',
    ]))
    expect(report.errors).toHaveLength(8)

    // Verify CLI exits non-zero on broken docs
    let exitStatus = 0
    try {
      execFileSync(process.execPath, [SCRIPT_PATH, root], { stdio: 'pipe' })
    } catch (err) {
      exitStatus = (err as { status?: number }).status ?? 1
    }
    expect(exitStatus).toBe(1)
  })
})
