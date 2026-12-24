export type CheckId = 'doctor' | 'lint' | 'stale' | 'orphans' | 'preflight'

/**
 * `look`: worth a look, nothing is broken. `info`: nothing was checked. `unknown`: no answer that says anything.
 * `unavailable`: Beads does not have this check for this kind of database.
 */
export type CheckState = 'good' | 'look' | 'failed' | 'info' | 'unknown' | 'unavailable'

export interface Finding {
  title: string
  /** The issue that it is about. */
  issue?: string
  detail?: string
  fix?: string
}

export interface Reading {
  state: CheckState
  /** The result in one or two plain sentences. */
  text: string
  findings: Finding[]
}

/** What a bd command printed, or the message with which it failed. */
export interface Answer {
  ok: boolean
  text: string
}

type Row = Record<string, unknown>

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const words = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const reading = (state: CheckState, text: string, findings: Finding[] = []): Reading => ({ state, text, findings })
const UNCLEAR = reading('unknown', 'BeadSpec+ cannot interpret this answer. It is shown below.')

/** Without the keys that have no value. */
function finding({ title, issue, detail, fix }: { [Key in keyof Finding]?: string }): Finding {
  return { title: title ?? issue ?? '', ...(issue && { issue }), ...(detail && { detail }), ...(fix && { fix }) }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function issueList(answer: unknown, idKey: string, detailKey: string | null, good: string, look: (n: number) => string): Reading {
  // bd prints null when it finds none.
  const rows = answer === null ? [] : answer
  if (!Array.isArray(rows) || !rows.every(row => isRow(row) && words(row[idKey]))) return UNCLEAR
  if (rows.length === 0) return reading('good', good)
  return reading('look', look(rows.length), rows.map((row: Row) => finding({
    issue: words(row[idKey]), title: words(row.title), detail: detailKey ? words(row[detailKey]) : undefined,
  })))
}

function doctor(answer: unknown): Reading {
  if (!isRow(answer) || !Array.isArray(answer.checks) || !answer.checks.every(isRow)) return UNCLEAR
  const checks: Row[] = answer.checks
  const withStatus = (status: string) => checks.filter(check => check.status === status)
  const problems = withStatus('error')
  const hints = withStatus('warning')
  if (checks.length === 0 || problems.length + hints.length + withStatus('ok').length < checks.length) return UNCLEAR
  if (problems.length + hints.length === 0) return reading('good', 'Beads and its database are in order.')
  const parts = [
    problems.length > 0 && count(problems.length, 'problem', 'problems'),
    hints.length > 0 && count(hints.length, 'suggestion', 'suggestions'),
  ].filter(Boolean)
  return reading(
    problems.length > 0 ? 'failed' : 'look',
    `${parts.join(' and ')} in ${count(checks.length, 'check', 'checks')}.`,
    [...problems, ...hints].map(({ name, message, detail, fix }) => finding({
      title: words(name), detail: [words(message), words(detail)].filter(Boolean).join('. '), fix: words(fix),
    })),
  )
}

function lint(answer: unknown): Reading {
  if (!isRow(answer)) return UNCLEAR
  const rows = answer.results === null ? [] : answer.results
  if (!Array.isArray(rows) || !rows.every(row => isRow(row) && words(row.id))) return UNCLEAR
  if (rows.length === 0) return reading('good', 'Every open issue has the sections that Beads recommends.')
  return reading('look', `${count(rows.length, 'issue misses', 'issues miss')} a section that Beads recommends.`, rows.map((row: Row) => {
    const missing = Array.isArray(row.missing) ? row.missing.filter(part => typeof part === 'string').map(part => part.replace(/^#+\s*/, '')) : []
    return finding({ issue: words(row.id), title: words(row.title), detail: missing.length > 0 ? `Missing: ${missing.join(', ')}` : undefined })
  }))
}

function preflight(text: string): Reading {
  const items = [...text.matchAll(/^\s*\[[ x]\]\s*([^:\n]+)(?::\s*(.+))?$/gm)].map(([, title, detail]) => finding({ title: title.trim(), detail: words(detail) }))
  return items.length === 0
    ? UNCLEAR
    : reading('info', `${count(items.length, 'thing', 'things')} to check yourself. BeadSpec+ did not check ${items.length === 1 ? 'it' : 'them'}.`, items)
}

const UNAVAILABLE = reading('unavailable', 'Not available for this kind of database. So nothing was checked here.')

/** The JSON in an answer. An error message has words before it. */
const jsonIn = (text: string) => text.includes('{') ? parse(text.slice(text.indexOf('{'))) : undefined

/**
 * Whether bd does not have a command for this kind of database. It answers with a code such as
 * proxy.doctor.unsupported, and with one of two sentences in a project joined with `bd connect`.
 */
export function isUnsupported(text: string): boolean {
  if (/not supported by the http backend|matching neither expressible shape refuses/.test(text)) return true
  const answer = jsonIn(text)
  return isRow(answer) && typeof answer.code === 'string' && (answer.code.endsWith('.unsupported') || answer.reason === 'unimplemented')
}

/** What the answer of a check means. An answer that says nothing is never called good. */
export function readCheck(check: CheckId, { ok, text }: Answer): Reading {
  if (isUnsupported(text)) return UNAVAILABLE
  if (!ok) {
    // bd doctor ends with an error when it finds a problem, and the message then holds its answer.
    const found = check === 'doctor' ? doctor(jsonIn(text)) : UNCLEAR
    return found === UNCLEAR ? reading('failed', 'This check could not run.') : found
  }
  if (!text.trim()) {
    return reading('unknown', check === 'doctor'
      ? 'Beads gave no answer. That is usual for a project that keeps its database in its own folder or uses a shared server.'
      : 'Beads gave no answer.')
  }
  switch (check) {
    case 'doctor': return doctor(parse(text))
    case 'lint': return lint(parse(text))
    case 'stale': return issueList(parse(text), 'id', null, 'Every open issue changed in the last 30 days.',
      n => `${count(n, 'issue has', 'issues have')} not changed for 30 days or more.`)
    case 'orphans': return issueList(parse(text), 'issue_id', 'latest_commit_message', 'No open issue is mentioned in a commit.',
      n => `${count(n, 'issue is', 'issues are')} mentioned in a commit, but ${n === 1 ? 'is' : 'are'} still open. The work may be finished.`)
    case 'preflight': return preflight(text)
  }
}

export function overallText(states: CheckState[]): string {
  const number = (state: CheckState) => states.filter(other => other === state).length
  const [failed, look, unknown] = [number('failed'), number('look'), number('unknown')]
  const sentences = [
    failed > 0 && `${count(failed, 'check', 'checks')} found a problem or could not run.`,
    look > 0 && `${count(look, 'check', 'checks')} found something to look at.`,
    unknown > 0 && `${count(unknown, 'check', 'checks')} gave no clear answer.`,
  ].filter(Boolean)
  if (sentences.length === 0) return 'Everything that was checked is in order.'
  return failed + look === 0 ? `No problems found. ${sentences.join(' ')}` : sentences.join(' ')
}
