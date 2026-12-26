// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupApps, click, mockCommands, renderApp, settle } from '../../test/renderApp'
import { SpecCoveragePanel } from './SpecCoveragePanel'

afterEach(cleanupApps)

describe('SpecCoveragePanel', () => {
  it('renders deterministic spec-guard coverage summary and expands scenario table', async () => {
    mockCommands({
      check_spec_coverage: () => ({
        total: 2,
        pass_selector: 1,
        pass_similarity: 0,
        uncertain: 1,
        fail: 0,
        skip: 0,
        baselined_failures: 0,
        scanned_test_files: 5,
        indexed_tests: 24,
        has_baseline: false,
        rows: [
          {
            id: 's1',
            spec_path: 'openspec/specs/auth/spec.md',
            requirement: 'Auth',
            scenario: 'Rejects empty email',
            verdict: 'pass_selector',
            selector: 'rejects an empty email',
            non_testable_reason: null,
            matched_test: 'rejects an empty email',
            matched_file: 'src/auth.test.ts',
            matched_line: 10,
            score_pct: 100,
            baselined: false,
            detail: 'Linked by explicit openspec-guard selector',
          },
          {
            id: 's2',
            spec_path: 'openspec/specs/auth/spec.md',
            requirement: 'Auth',
            scenario: 'Locks after 5 failures',
            verdict: 'uncertain',
            selector: null,
            non_testable_reason: null,
            matched_test: 'locks account after repeated failures',
            matched_file: 'src/auth.test.ts',
            matched_line: 30,
            score_pct: 38,
            baselined: false,
            detail: 'Possible candidate (38%)',
          },
        ],
      }),
    })

    await renderApp(<SpecCoveragePanel project="/repo/demo" />)
    await settle()

    expect(document.body.textContent).toContain('Spec Test Coverage')
    expect(document.body.textContent).toContain('1/2 matched')
    expect(document.body.textContent).toContain('1 uncertain')

    const inspectBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      b => b.textContent?.includes('Inspect scenarios'),
    )
    expect(inspectBtn).toBeDefined()
    await click(inspectBtn!)
    await settle()

    expect(document.body.textContent).toContain('Rejects empty email')
    expect(document.body.textContent).toContain('Copy selector')
  })
})
