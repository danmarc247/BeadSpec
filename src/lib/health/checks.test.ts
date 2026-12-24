import { describe, expect, it } from 'vitest'
import { isUnsupported, overallText, readCheck } from './checks'

// The answers are those of bd 1.4.1, shortened. "ok" says whether the command itself worked.
const lint = JSON.stringify({ total: 3, issues: 2, results: [
  { id: 'hb-gu0', title: 'Tide tables', type: 'bug', missing: ['## Steps to Reproduce', '## Acceptance Criteria'], warnings: 2 },
  { id: 'hb-kww', title: 'Berths', type: 'feature', missing: ['## Acceptance Criteria'], warnings: 1 },
] })
const orphans = JSON.stringify([{ issue_id: 'hb-gu0', title: 'Tide tables', status: 'open', latest_commit: '5852ed4', latest_commit_message: 'Fix it (hb-gu0)' }])
const doctor = (checks: object[], overall_ok: boolean) => JSON.stringify({ path: '/p', checks, overall_ok, cli_version: '1.4.1' }, null, 2)

describe('readCheck', () => {
  it('names the issues with missing sections', () => {
    expect(readCheck('lint', { ok: true, text: lint })).toEqual({
      state: 'look',
      text: '2 issues miss a section that Beads recommends.',
      findings: [
        { issue: 'hb-gu0', title: 'Tide tables', detail: 'Missing: Steps to Reproduce, Acceptance Criteria' },
        { issue: 'hb-kww', title: 'Berths', detail: 'Missing: Acceptance Criteria' },
      ],
    })
    expect(readCheck('lint', { ok: true, text: '{"total":0,"issues":0,"results":[]}' }).state).toBe('good')
  })

  it('names issues that a commit mentions, or that nobody touched', () => {
    expect(readCheck('orphans', { ok: true, text: orphans })).toMatchObject({
      state: 'look', text: '1 issue is mentioned in a commit, but is still open. The work may be finished.',
      findings: [{ issue: 'hb-gu0', title: 'Tide tables', detail: 'Fix it (hb-gu0)' }],
    })
    expect(readCheck('stale', { ok: true, text: '[{"id":"hb-1","title":"Old"}]' })).toMatchObject({
      state: 'look', text: '1 issue has not changed for 30 days or more.', findings: [{ issue: 'hb-1', title: 'Old' }],
    })
  })

  it('takes null for an empty list, as bd prints it', () => {
    expect(readCheck('stale', { ok: true, text: 'null' }).state).toBe('good')
    expect(readCheck('orphans', { ok: true, text: '[]\n' }).state).toBe('good')
  })

  it('reads the problems of doctor, also when bd ends with an error because of them', () => {
    const answer = doctor([
      { name: 'Installation', status: 'ok', message: 'ok' },
      { name: 'Git Hooks', status: 'warning', message: 'Not installed', fix: 'Run: bd hooks install' },
      { name: 'Schema', status: 'error', message: 'Too old' },
    ], false)
    const reading = readCheck('doctor', { ok: false, text: `bd command failed: \n${answer}` })
    expect(reading).toEqual({
      state: 'failed', text: '1 problem and 1 suggestion in 3 checks.',
      findings: [
        { title: 'Schema', detail: 'Too old' },
        { title: 'Git Hooks', detail: 'Not installed', fix: 'Run: bd hooks install' },
      ],
    })
    expect(readCheck('doctor', { ok: true, text: doctor([{ name: 'Schema', status: 'ok' }], true) })).toEqual({
      state: 'good', text: 'Beads and its database are in order.', findings: [],
    })
  })

  it('never calls an empty or unknown answer good', () => {
    // bd doctor ends without an error and without an answer for a database in the project's folder.
    expect(readCheck('doctor', { ok: true, text: '' })).toMatchObject({ state: 'unknown', text: expect.stringContaining('gave no answer') })
    for (const text of ['', '{"checks":3}', '[1, 2]', 'plain words', '{"results":"?"}', '3']) {
      for (const check of ['doctor', 'lint', 'stale', 'orphans'] as const) {
        expect(readCheck(check, { ok: true, text }).state, `${check} ${text}`).toBe('unknown')
      }
    }
  })

  it('says when a check could not run', () => {
    expect(readCheck('lint', { ok: false, text: 'bd command timed out; its outcome may be uncertain' })).toEqual({
      state: 'failed', text: 'This check could not run.', findings: [],
    })
  })

  it('calls a check that this kind of database does not have not available, never a failure', () => {
    // bd 1.4 for a database in proxied-server mode, inside WSL.
    const answer = '{\n  "code": "proxy.doctor.unsupported",\n  "error": "doctor is not supported in proxied-server mode",\n  "mutates": false,\n  "reason": "unimplemented",\n  "schema_version": 1\n}'
    const notAvailable = { state: 'unavailable', text: 'Not available for this kind of database. So nothing was checked here.', findings: [] }
    expect(readCheck('doctor', { ok: false, text: `WSL command failed: \n${answer}` })).toEqual(notAvailable)
    expect(readCheck('doctor', { ok: true, text: answer })).toEqual(notAvailable)
    expect(readCheck('lint', { ok: false, text: answer.replace('doctor', 'lint') })).toEqual(notAvailable)
    // Any other error with a code stays a failure.
    expect(readCheck('doctor', { ok: false, text: '{"code":"proxy.connection.refused","error":"no","reason":"io"}' }).state).toBe('failed')
  })

  // Recorded from bd 1.4.2 in a project joined with `bd connect`.
  it.each([
    ['stale', '{\n  "error": "operation \\"GetStaleIssues\\" not supported by the http backend",\n  "schema_version": 1\n}'],
    ['lint', 'Error: listIssues: a raw SearchIssues call matching neither expressible shape refuses (the off-role SearchIssues bridge serves TWO shapes and no others)'],
    ['orphans', '{\n  "error": "unable to find orphaned issues: getting open issues: listIssues: a raw SearchIssues call matching neither expressible shape refuses"\n}'],
  ] as const)('calls %s not available over a shared server', (check, text) => {
    expect(readCheck(check, { ok: false, text: `bd command failed: ${text}` }).state).toBe('unavailable')
    expect(isUnsupported(`bd command failed: ${text}`)).toBe(true)
  })

  it('shows the preflight as the checklist that it is', () => {
    const text = 'PR Readiness Checklist:\n\n[ ] Tests pass: run your project\'s test suite\n[ ] No beads pollution: check the diff\n\nRun \'bd preflight --check\' to validate automatically.'
    expect(readCheck('preflight', { ok: true, text })).toEqual({
      state: 'info', text: '2 things to check yourself. BeadSpec+ did not check them.',
      findings: [{ title: 'Tests pass', detail: 'run your project\'s test suite' }, { title: 'No beads pollution', detail: 'check the diff' }],
    })
  })
})

describe('overallText', () => {
  it('counts what needs a look and never hides what is unknown', () => {
    expect(overallText(['good', 'info', 'good'])).toBe('Everything that was checked is in order.')
    expect(overallText(['good', 'look', 'look', 'info'])).toBe('2 checks found something to look at.')
    expect(overallText(['failed', 'look', 'good'])).toBe('1 check found a problem or could not run. 1 check found something to look at.')
    expect(overallText(['good', 'unavailable'])).toBe('Everything that was checked is in order.')
    expect(overallText(['good', 'unknown'])).toBe('No problems found. 1 check gave no clear answer.')
  })
})
