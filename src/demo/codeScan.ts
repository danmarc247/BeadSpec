import type { CodeFinding, CodeScan, CodeScanSource, FindingIssue } from '../bindings'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'
import type { DemoProject } from './project'

type Draft = Omit<CodeFinding, 'key' | 'rule_text' | 'help_url' | 'code'> & Partial<Pick<CodeFinding, 'rule_text' | 'help_url' | 'code'>>

const SQL = {
  tool: 'CodeQL', rule: 'js/sql-injection', level: 'error', priority: 1,
  rule_text: 'Database query built from user-controlled sources', help_url: 'https://codeql.github.com/codeql-query-help/javascript/js-sql-injection/',
} as const
const UNUSED = {
  tool: 'CodeQL', rule: 'js/unused-local-variable', level: 'note', priority: 3,
  rule_text: 'Unused variable, import, function or class', help_url: 'https://codeql.github.com/codeql-query-help/javascript/js-unused-local-variable/',
} as const
const REGEX = {
  tool: 'CodeQL', rule: 'js/redos', level: 'warning', priority: 2,
  rule_text: 'Inefficient regular expression', help_url: 'https://codeql.github.com/codeql-query-help/javascript/js-redos/',
} as const

/** harbor-h1w was created from this one. */
const DECODER: Draft = {
  tool: 'Trivy', rule: 'CVE-2026-0117', level: 'error', priority: 0, rule_text: 'Heap overflow when decoding images',
  message: 'image-decoder 2.1.0 has a known vulnerability. Version 2.1.4 fixes it.', file: 'package-lock.json', line: 1204,
}

const FILE: Draft[] = [
  DECODER,
  { ...SQL, message: 'This query string depends on a user-provided value.', file: 'src/reservations/search.ts', line: 42, code: 'return db.query(`SELECT * FROM berths WHERE name = \'${name}\'`)' },
  { ...SQL, message: 'This query string depends on a user-provided value.', file: 'src/reports/export.ts', line: 18, code: 'const rows = await db.query(text)' },
  { ...REGEX, message: 'This part of the regular expression may cause exponential backtracking.', file: 'src/import/boatNames.ts', line: 7, code: 'const NAME = /^(\\w+\\s?)*$/' },
  { ...UNUSED, message: 'Unused import addDays.', file: 'src/reservations/search.ts', line: 3, code: 'import { addDays } from \'../dates\'' },
  { ...UNUSED, message: 'Unused variable tide.', file: 'src/reservations/overlap.ts', line: 61, code: 'const tide = await nextTide(berth)' },
]
const COMMENTS: Draft[] = [
  { tool: 'Comments', rule: 'FIXME', rule_text: 'Code that is known to be wrong', level: 'warning', priority: 2, message: 'summer time is off by one hour', file: 'src/dates.ts', line: 24, code: '// FIXME: summer time is off by one hour' },
  { tool: 'Comments', rule: 'TODO', rule_text: 'Work that was left for later', level: 'note', priority: 3, message: 'show the depth of the berth', file: 'src/map/BerthCard.tsx', line: 88, code: '{/* TODO: show the depth of the berth */}' },
  { tool: 'Comments', rule: 'TODO', rule_text: 'Work that was left for later', level: 'note', priority: 3, message: 'read the limit from the settings', file: 'src/reservations/overlap.ts', line: 12, code: 'const LIMIT = 50 // TODO(maya): read the limit from the settings' },
]

/** Mirrors src-tauri/src/code_scan: a finding that was imported comes back with its issue. */
export function createCodeScanHandlers(
  { scenario, findings: extra }: DemoOptions, project: DemoProject,
): Pick<CommandHandlers, 'pickScanFile' | 'readCodeScan' | 'importCodeFindings'> {
  const keyOf = ({ rule, file, message }: Draft) => `${rule} ${file} ${message}`
  const imported = new Map([[keyOf(DECODER), 'harbor-h1w']])

  const issueOf = (key: string): FindingIssue | null => {
    const task = project.tasks.get(imported.get(key) ?? '')
    return task ? { id: task.id, title: task.title, status: task.status } : null
  }
  const read = (source: CodeScanSource): CodeScan => {
    const more = Array.from({ length: extra }, (_, i): Draft => ({
      tool: 'CodeQL', rule: `js/rule-${i % 40}`, level: 'warning', priority: 2, message: `Generated finding ${i + 1}`, file: `src/generated/file${i % 300}.ts`, line: i + 1,
    }))
    const drafts = scenario === 'empty' ? [] : source.kind === 'comments' ? COMMENTS : [...FILE, ...more]
    const findings = drafts.map((draft): CodeFinding => ({ rule_text: null, help_url: null, code: null, ...draft, key: keyOf(draft) }))
    return {
      tools: source.kind === 'comments' ? ['Comments'] : ['CodeQL', 'Trivy'],
      findings: findings.map(finding => ({ finding, issue: issueOf(finding.key) })),
      total: findings.length,
      settled: source.kind === 'comments' ? 0 : 4,
    }
  }
  return {
    pickScanFile: () => '/home/dev/scans/harbor.sarif',
    readCodeScan: (_path, source) => (scenario === 'error' ? fail('This is not a SARIF file: it has no "runs"') : read(source)),
    importCodeFindings: (_path, findings, labels) => findings.map(({ key, message, file, priority, level }) => {
      const known = issueOf(key)
      if (known) return { key, outcome: { kind: 'exists', id: known.id } }
      const id = project.create(`${message.replace(/\.$/, '')} (${file?.split('/').pop()})`, message, priority, level === 'note' ? 'task' : 'bug')
      for (const label of labels) project.addLabel(id, label)
      imported.set(key, id)
      return { key, outcome: { kind: 'created', id } }
    }),
  }
}
