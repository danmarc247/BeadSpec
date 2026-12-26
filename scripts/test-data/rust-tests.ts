// The files and folders in src-tauri/tests with tests that `cargo test` skips, by what they need.
// rust-tests.test.ts fails when one is missing here.
import { readFileSync, readdirSync } from 'node:fs'
import { join, parse, sep } from 'node:path'

/** Need the sample project. `bun run test:integration` runs them once with each backend. */
export const PROJECT_TESTS = ['integration', 'mcp']
/** Need only bd and dolt, and create their own projects. `bun run test:integration` runs them once. */
export const BD_TESTS = ['actions', 'issue_changes', 'needs_you_writes', 'shared_server', 'status_changes']
/** Start the real app and close its window. `bun run test:integration` runs them once, on Linux and in CI on Windows. */
export const DESKTOP_TESTS = ['closing']
/** Need the mock trackers. `bun run test:trackers` runs them. */
export const TRACKER_TESTS = ['trackers']

/**
 * `INTEGRATION_PART` runs one part of `bun run test:integration`, so that slow computers can share the work.
 * Together, the parts run everything once. Without it, everything runs.
 */
export const PARTS: Record<string, { includes: (test: string) => boolean; args: string[] }> = {
  'changes-embedded': { includes: test => test === 'issue_changes', args: ['embedded_'] },
  'changes-server': { includes: test => test === 'issue_changes', args: ['--skip', 'embedded_'] },
  rest: { includes: test => test !== 'issue_changes', args: [] },
}

const IGNORED = /^\s*#\[(ignore\b|cfg_attr\([^\]]*,\s*ignore\b)/m

/** Names of the test programs in `folder` with ignored tests, sorted. */
export function testsWithIgnored(folder: string): string[] {
  const names = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter(path => path.endsWith('.rs') && IGNORED.test(readFileSync(join(folder, path), 'utf8')))
    .map(path => parse(path.split(sep)[0]).name)
  return [...new Set(names)].sort()
}
