import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ISSUE_QUERY_FAMILIES, MENTION_FAMILIES } from '../hooks/projectInvalidation'
import { SPEC_QUERY_FAMILIES } from '../hooks/useSpecReview'

const SRC = join(process.cwd(), 'src')
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter(name => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !/(^|[\\/])(test|demo|__tests__)[\\/]/.test(name))
  .map(name => readFileSync(join(SRC, name), 'utf8'))

/** Names of queries that hold data of one project: `['name', project, …]`. */
const inUse = new Set(sources.flatMap(source =>
  [...source.matchAll(/\[\s*'([a-zA-Z-]+)',\s*\w*project\w*\s*[!,\]]/gi)].map(match => match[1])))
const listed = new Set([...ISSUE_QUERY_FAMILIES, ...MENTION_FAMILIES, ...SPEC_QUERY_FAMILIES])

/** Not loaded again when an issue or a spec changes, by reason. */
const INDEPENDENT = [
  // Read every time the dialog or editor opens. Saving checks that nothing changed in between.
  'archive-preview', 'change-details', 'code-scan', 'formula-form', 'formula-preview', 'import-preview', 'planning-file',
  // A check that somebody starts, or whose key changes with what it checks.
  'clean-up-checks', 'openspec-report', 'spec-validation', 'spec-validation-all', 'validation-history',
  // The code, its history and pull requests. `isLinkedCodeOf` reloads the ones linked to an issue.
  'gitRefs', 'github-repository', 'gitnexus-changed-symbols', 'gitnexus-impact', 'gitnexus-process', 'gitnexus-processes',
  'gitnexus-status', 'gitnexus-symbol', 'openspec-worktrees', 'symbol-hits', 'trace-commits', 'trace-files', 'trace-named',
  'trace-patch', 'trace-pull-diff', 'trace-pulls', 'web-git-summary',
  // Tools, settings and permissions.
  'beads-setup', 'cass-build', 'cass-status', 'dolt-sync', 'dolt-sync-status', 'openspec-places', 'openspec-setup',
  'project-backend-status', 'project-settings', 'ruflo-available', 'spec-schemas', 'web-city-overview',
  'web-project-permission', 'workflow-definitions',
  // Work of agents, and what was done here.
  'openspec-agent-runs', 'ruflo-events', 'ruflo-sessions', 'sessions', 'undo-list',
]

it('reloads only queries that exist', () => {
  expect([...listed].filter(name => !inUse.has(name))).toEqual([])
})

it('knows for every query of a project whether a changed issue or spec makes it outdated', () => {
  expect([...inUse].filter(name => !listed.has(name)).sort()).toEqual([...INDEPENDENT].sort())
})
