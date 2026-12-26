import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BD_TESTS, DESKTOP_TESTS, PARTS, PROJECT_TESTS, TRACKER_TESTS, testsWithIgnored } from './rust-tests.ts'

const ROOT = resolve(import.meta.dirname, '../..')

describe('ignored Rust tests', () => {
  // `cargo test` skips them, so a file that is on no list never runs.
  it('are all on a list that the Integration workflow runs', () => {
    expect(testsWithIgnored(join(ROOT, 'src-tauri/tests'))).toEqual([...PROJECT_TESTS, ...BD_TESTS, ...DESKTOP_TESTS, ...TRACKER_TESTS].sort())
  })

  it('are run by the Integration workflow', () => {
    const workflow = readFileSync(join(ROOT, '.github/workflows/integration.yml'), 'utf8')
    const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    expect(workflow).toMatch(/run: bun run test:integration\r?$/m)
    expect(workflow).toMatch(/run: bun run test:trackers\r?$/m)
    // Each part runs on Windows, and Linux runs everything at once.
    expect([...workflow.matchAll(/part: ([\w-]+) \}/g)].map(match => match[1])).toEqual(Object.keys(PARTS))
    expect(scripts['test:integration']).toBe('node scripts/test-data/integration.ts')
  })
})

describe('testsWithIgnored', () => {
  let folder: string
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'beadspec-rust-tests-')) })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  it('finds every way to ignore a test, in files and in folders', () => {
    const files = {
      'reason.rs': '#[test]\n#[ignore = "needs bd"]\nfn a() {}',
      'plain.rs': '#[test]\n    #[ignore]\nfn a() {}',
      'conditional.rs': '#[test]\n#[cfg_attr(\n    windows,\n    ignore = "needs bd"\n)]\nfn a() {}',
      'nested/main.rs': 'mod real;',
      'nested/real.rs': '#[ignore]',
      'normal.rs': '// #[ignore] in a comment\n#[test]\nfn ignore() {}',
      'fixtures/data.txt': '#[ignore]',
    }
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(folder, path, '..'), { recursive: true })
      writeFileSync(join(folder, path), text)
    }
    expect(testsWithIgnored(folder)).toEqual(['conditional', 'nested', 'plain', 'reason'])
  })
})
