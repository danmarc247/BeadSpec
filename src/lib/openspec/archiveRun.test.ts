// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ArchivePreview } from '../../bindings'
import { cleanUp, mockBackend } from '../../test/render'
import { archiveChanges, describeEffect, previewChanges } from './archiveRun'

afterEach(cleanUp)

const spec = (...names: string[]) => `# berths\n\n## Purpose\n\nBerths.\n\n## Requirements\n\n${names.map(name => `### Requirement: ${name}\n\nIt SHALL work.\n`).join('\n')}`
const preview = (name: string, values: Partial<ArchivePreview> = {}): ArchivePreview => ({
  archived_as: `2026-12-24-${name}`, refusal: null, unfinished_tasks: false, merges: [], warnings: [], agent_actions: { before: [], completed: [], problem: null }, fingerprint: `f-${name}`, ...values,
})

/** Three changes that each add a requirement to the same spec. */
function backend(override: (name: string, archived: string[]) => Partial<ArchivePreview> = () => ({})) {
  const archived: string[] = []
  const log: string[] = []
  mockBackend({
    handlers: {
      preview_archive: ({ change }) => {
        const name = String(change)
        log.push(`preview ${name}`)
        return preview(name, {
          fingerprint: `f-${name}-${archived.length}`,
          merges: [{ id: 'berths', before: spec('Base', ...archived), after: spec('Base', ...archived, name) }],
          ...override(name, archived),
        })
      },
      archive_change: ({ change, fingerprint, allowUnfinished }) => {
        const name = String(change)
        log.push(`archive ${name} ${String(fingerprint)} ${String(allowUnfinished)}`)
        archived.push(name)
        return `2026-12-24-${name}`
      },
    },
  })
  return { log }
}

describe('archiving several changes', () => {
  it('archives them in order, each after a new preview', async () => {
    const { log } = backend()
    const previews = await previewChanges('/p', ['a', 'b'])
    expect(previews.map(({ problem }) => problem)).toEqual([null, null])
    log.length = 0
    const progress: number[] = []
    expect(await archiveChanges('/p', previews, { onProgress: done => progress.push(done) })).toEqual([
      { name: 'a', outcome: { kind: 'archived', as: '2026-12-24-a' } }, { name: 'b', outcome: { kind: 'archived', as: '2026-12-24-b' } },
    ])
    expect(log).toEqual(['preview a', 'archive a f-a-0 false', 'preview b', 'archive b f-b-1 false'])
    expect(progress).toEqual([1, 2])
  })

  it('leaves out a change whose effect is different now, and goes on with the next', async () => {
    const { log } = backend((name, archived) => name === 'b' && archived.length > 0 ? { merges: [{ id: 'berths', before: spec('Base', 'a'), after: spec('Base') }] } : {})
    const results = await archiveChanges('/p', await previewChanges('/p', ['a', 'b', 'c']))
    expect(results.map(({ outcome }) => outcome.kind)).toEqual(['archived', 'failed', 'archived'])
    expect(log.some(entry => entry.startsWith('archive b'))).toBe(false)
  })

  it('names a refusal and new open tasks, and archives neither', async () => {
    const { log } = backend(name => name === 'a' ? { refusal: { code: 'archive_validation_failed', message: 'Validation failed', fix: null } } : { unfinished_tasks: true })
    const previews = await previewChanges('/p', ['a', 'b'])
    expect(previews.map(({ problem }) => problem)).toEqual(['The checks of this change found errors.\nValidation failed', 'It has unfinished tasks now.'])
    expect((await archiveChanges('/p', previews)).map(({ outcome }) => outcome.kind)).toEqual(['failed', 'failed'])
    expect(log.some(entry => entry.startsWith('archive'))).toBe(false)
  })

  it('stops before the next change', async () => {
    backend()
    const abort = new AbortController()
    const results = await archiveChanges('/p', await previewChanges('/p', ['a', 'b']), { signal: abort.signal, onProgress: () => abort.abort() })
    expect(results.map(({ outcome }) => outcome.kind)).toEqual(['archived', 'not_started'])
  })

  it('sums up what changes in the specs', () => {
    expect(describeEffect(preview('a'))).toBe('Changes no main spec.')
    expect(describeEffect(preview('a', {
      merges: [{ id: 'x', before: null, after: spec('A', 'B') }, { id: 'y', before: spec('C'), after: spec('D').replace('work', 'float') }],
    }))).toBe('Requirements in 2 specs: 3 new, 1 removed.')
  })
})
