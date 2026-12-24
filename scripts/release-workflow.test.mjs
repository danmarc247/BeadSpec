import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const workflow = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')

// A tag or branch of an action can be moved to other code. A commit cannot.
it('uses only actions that are pinned to a commit', () => {
  const actions = [...workflow.matchAll(/uses:\s*(.+)/g)].map(match => match[1])
  expect(actions.length).toBeGreaterThan(0)
  expect(actions.filter(action => !/^[\w./-]+@[0-9a-f]{40} # \S+$/.test(action))).toEqual([])
})

// The build runs code of every package. Updates need a job of their own that only signs.
it('does not give the update signing key to the build', () => {
  expect(workflow).not.toContain('TAURI_SIGNING_PRIVATE_KEY')
})

// Other workflows can write to a shared cache.
it('builds without a shared cache', () => {
  expect(workflow).not.toMatch(/rust-cache|actions\/cache/)
})
