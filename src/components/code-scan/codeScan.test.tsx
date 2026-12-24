// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CodeFinding, CodeScan, ImportedFinding } from '../../bindings'
import { PROJECT, click, closeApp, find, press, renderApp, settle, text, type AppOptions } from '../../test/app'

afterEach(closeApp)

const finding = (key: string, over: Partial<CodeFinding> = {}): CodeFinding => ({
  key, tool: 'CodeQL', rule: 'js/redos', rule_text: null, help_url: null, level: 'warning', priority: 2, message: `Message ${key}`,
  file: 'src/a.ts', line: 1, code: null, ...over,
})
const SCAN: CodeScan = {
  tools: ['CodeQL'], total: 4, settled: 2,
  findings: [
    { finding: finding('one'), issue: null },
    { finding: finding('two', { file: 'src/b.ts' }), issue: null },
    { finding: finding('three', { rule: 'js/eval', level: 'error', priority: 1 }), issue: null },
    { finding: finding('known'), issue: { id: 'harbor-9', title: 'Known', status: 'closed' } },
  ],
}

type Import = (findings: CodeFinding[]) => ImportedFinding[]
const createAll: Import = findings => findings.map(({ key }) => ({ key, outcome: { kind: 'created', id: `harbor-${key}` } }))

async function open(importFindings = createAll, handlers: AppOptions['handlers'] = {}) {
  const app = await renderApp({
    handlers: {
      pick_scan_file: () => '/scans/harbor.sarif',
      read_code_scan: () => SCAN,
      import_code_findings: ({ findings }) => importFindings(findings as CodeFinding[]),
      ...handlers,
    },
    workspace: { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:harbor', label_repo: 'repo:harbor' } as AppOptions['workspace'],
  })
  // The app has its own copy of every module; see renderApp.
  const { openCodeScan } = await import('../../stores/codeScan')
  await act(async () => { openCodeScan(PROJECT) })
  await settle()
  const sent = () => app.calls.filter(call => call.command === 'import_code_findings').map(({ args }) => ({
    keys: (args.findings as CodeFinding[]).map(({ key }) => key), labels: args.labels,
  }))
  return { ...app, sent }
}
const openFile = async () => { await click(find('button', 'Choose a file…')); await settle() }
const check = (label: RegExp) => find('input[type=checkbox]', label) as HTMLInputElement

describe('the import from a code scan', () => {
  it('says that no scanner is started, and reads a file only after it was chosen', async () => {
    const { calls } = await open()
    expect(text()).toContain('BeadSpec+ only reads the file')
    expect(calls.some(({ command }) => command === 'read_code_scan')).toBe(false)
    await openFile()
    expect(calls.find(({ command }) => command === 'read_code_scan')?.args).toEqual({
      projectPath: PROJECT, source: { kind: 'file', path: '/scans/harbor.sarif' },
    })
    expect(text()).toContain('2 passed, fixed or suppressed results left out')
  })

  it('stays where it is when the file picker is closed', async () => {
    const { calls } = await open(createAll, { pick_scan_file: () => null })
    await openFile()
    expect(calls.some(({ command }) => command === 'read_code_scan')).toBe(false)
    expect(find('button', 'Choose a file…')).toBeTruthy()
  })

  it('leaves out findings with an issue and creates the chosen ones', async () => {
    const { sent } = await open()
    await openFile()
    expect(text()).toContain('3 of 4 findings')
    expect(text()).not.toContain('Message known')
    expect((find('button', 'Create issues') as HTMLButtonElement).disabled).toBe(true)
    await click(check(/^Rule js\/redos/))
    await click(find('button', 'Create 2 issues'))
    await settle()
    expect(sent()).toEqual([{ keys: ['one', 'two'], labels: ['branch:main', 'worktree:harbor', 'repo:harbor', 'code-scan'] }])
    expect(text()).toContain('2 issues were created.')
    expect(text()).toContain('1 of 4 findings')
  })

  it('keeps what failed selected, so that it can be tried again', async () => {
    let failing = true
    const { sent } = await open(findings => findings.map(({ key }) => ({
      key, outcome: failing && key === 'two' ? { kind: 'failed', error: 'database is read only' } : { kind: 'created', id: `harbor-${key}` },
    })))
    await openFile()
    await click(find('label', /^Select all/).querySelector('input')!)
    await click(find('button', 'Create 3 issues'))
    await settle()
    expect(text()).toContain('2 issues were created. 1 could not be created and is still selected.')
    expect(text()).toContain('database is read only')
    failing = false
    await click(find('button', 'Create 1 issue'))
    await settle()
    expect(sent().map(({ keys }) => keys)).toEqual([['one', 'two', 'three'], ['two']])
    expect(text()).toContain('1 issue was created.')
  })

  it('asks before it creates very many issues', async () => {
    const many: CodeScan = { ...SCAN, findings: Array.from({ length: 60 }, (_, i) => ({ finding: finding(`n${i}`, { line: i + 1 }), issue: null })) }
    const { sent } = await open(createAll, { read_code_scan: () => many })
    await openFile()
    await click(find('label', /^Select all/).querySelector('input')!)
    await click(find('button', 'Create 60 issues'))
    expect(sent()).toEqual([])
    expect(text()).toContain('This creates 60 issues, one for each finding.')
    await click(find('button', 'Yes, create 60 issues'))
    await settle(20)
    expect(sent().flatMap(({ keys }) => keys)).toHaveLength(60)
  })

  it('says why a file cannot be read', async () => {
    await open(createAll, { read_code_scan: () => { throw 'This is not a SARIF file: it has no "runs"' } })
    await openFile()
    expect(text()).toContain('This file could not be read')
    expect(text()).toContain('it has no "runs"')
    await click(find('button', 'Back'))
    expect(find('button', 'Find comments')).toBeTruthy()
  })

  it('moves with the arrow keys and closes a rule', async () => {
    await open()
    await openFile()
    const eval_ = check(/^Rule js\/eval/)
    eval_.focus()
    await press({ key: 'ArrowLeft', code: 'ArrowLeft' }, eval_)
    expect(text()).not.toContain('Message three')
    await press({ key: 'ArrowRight', code: 'ArrowRight' }, eval_)
    expect(text()).toContain('Message three')
    await press({ key: 'ArrowDown', code: 'ArrowDown' }, eval_)
    await settle(30)
    expect(document.activeElement).toBe(check(/^src\/a\.ts, 1/))
  })
})
