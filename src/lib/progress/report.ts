import type { ProgressOverview } from '../../bindings'
import type { ForecastResult } from './forecast'
import type { ActiveFilter } from '../view-filters'
import { formatPct, type OverviewSummary } from './measures'
import { closedHeading, FORECAST_DAYS, PERIODS, type ProgressWindow } from './time'
import { formatMinutes } from '../format/duration'
import { DUE_HEADING, dueSentence, formatPace, JUST_PLANNED, plural, untilLabel } from './words'

export type ReportFormat = 'plain' | 'markdown'

export interface ReportInput {
  projectName: string
  date: Date
  overview: ProgressOverview
  summary: OverviewSummary
  forecast: ForecastResult
  search: string
  filters: readonly ActiveFilter[]
  window: ProgressWindow
  isFiltered: boolean
  totalPieceCount: number
}

/** Escape Markdown metacharacters in user-authored titles and collapse newlines. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/\r?\n+/g, ' ')
    .replace(/([[\]*_<>|#`])/g, '\\$1')
    .trim()
}

function cleanPlain(text: string): string {
  return text.replace(/\r?\n+/g, ' ').trim()
}

/** With the time, because the shorter periods are only hours long. */
export function formatReportDate(date: Date): string {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  return `${day}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

function punctuate(sentence: string): string {
  const trimmed = sentence.trim()
  if (!trimmed) return ''
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

/**
 * Generate a status report in plain text (for chat) or Markdown.
 *
 * Rules from DESIGN.md section 6:
 * - Same figures and limits as the page.
 * - Names active filters when filtered.
 * - Omits the overall percentage if either source failed to load.
 * - No raw IDs, no person names.
 * - Plain manager wording ("closed", never "archived"; never "agreed"/"approved").
 */
export function formatProgressReport(input: ReportInput, format: ReportFormat): string {
  const md = format === 'markdown'
  const text = (s: string) => (md ? escapeMarkdown(s) : cleanPlain(s))
  const bold = (s: string) => (md ? `**${s}**` : s)
  const heading = (s: string) => (md ? `\n## ${s}` : `\n${s}`)
  const li = (s: string) => `- ${s}`

  const { overview, summary, forecast, search, filters, isFiltered, totalPieceCount } = input
  const { span } = PERIODS[input.window.period]
  const hasPartialError = Boolean(overview.items_error || overview.plans_error)
  const lines: string[] = []

  const title = `${text(input.projectName)}: status on ${formatReportDate(input.date)}`
  lines.push(md ? `# ${title}` : title, '')

  if (isFiltered) {
    const parts: string[] = []
    if (search.trim()) parts.push(`search "${text(search.trim())}"`)
    for (const label of new Set(filters.map(filter => filter.label))) {
      const values = filters.filter(filter => filter.label === label).map(filter => text(filter.text))
      parts.push(`${label.toLowerCase()}: ${values.join(', ')}`)
    }
    lines.push(
      `Filtered view (${summary.pieces.length} of ${totalPieceCount} shown: ${parts.join('; ')}).`,
    )
  }

  if (hasPartialError) {
    lines.push('No overall figure right now: one data source could not be loaded.')
  } else if (summary.total === 0) {
    lines.push('No counted items in open plans or groups yet.')
  } else {
    const pctText = formatPct(summary.done, summary.total)
    const scopeText = isFiltered
      ? `of the ${summary.measured.length} shown`
      : `in ${plural(summary.measured.length, 'open plan or group', 'open plans and groups')}`
    lines.push(
      `${bold(`${pctText} done`)}: ${summary.done.toLocaleString('en-GB')} of ${summary.total.toLocaleString('en-GB')} items ${scopeText}.`,
    )
  }

  if (!overview.items_error && !summary.isJustPlanned) {
    lines.push(
      `Last ${span}: ${summary.finishedInPeriod} finished, ${summary.addedTotalInPeriod} added (${summary.addedNewInPeriod} in new plans).`,
    )
    const { perActiveHour, medianMinutes } = summary.pace
    if (perActiveHour !== null) lines.push(`Pace: ${formatPace(perActiveHour)}.`)
    if (medianMinutes !== null) lines.push(`Median time from start to close: ${formatMinutes(medianMinutes)}.`)
  } else if (summary.isJustPlanned) {
    lines.push(JUST_PLANNED)
  }

  if (forecast.kind === 'range') {
    lines.push(`${forecast.message}, going by the last ${FORECAST_DAYS} days.`)
  } else if (forecast.reason !== 'done') {
    lines.push(isFiltered ? forecast.message : `No estimate. ${forecast.message}`)
  }

  if (summary.writing.length > 0) {
    lines.push(
      `Not counted: ${summary.writing.map((w) => text(w.piece.title)).join(', ')} (still being written).`,
    )
  }

  // Working on now
  if (summary.activeItems.length > 0) {
    lines.push(heading('Working on now'))
    for (const item of summary.activeItems.slice(0, 8)) {
      const planNote = item.piece_title ? ` (${text(item.piece_title)})` : ''
      lines.push(li(`${text(item.title)}${planNote}`))
    }
  }

  // Needs a decision
  const decisions = summary.causes.filter((c) => c.kind === 'decision')
  if (decisions.length > 0) {
    lines.push(heading('Needs a decision'))
    for (const c of decisions) {
      const holdText = c.holds > 0 ? ` Holds up ${plural(c.holds, 'item')}.` : ''
      lines.push(li(`${punctuate(text(c.title))}${holdText}`))
    }
  }

  // Stuck for another reason
  const otherCauses = summary.causes.filter((c) => c.kind !== 'decision')
  if (otherCauses.length > 0) {
    lines.push(heading('Stuck for another reason'))
    for (const c of otherCauses) {
      const reasonText = c.reason
        ? ` ${punctuate(text(c.reason))}`
        : c.kind === 'circle'
          ? ' These items wait for each other.'
          : c.kind === 'postponed' && c.until
            ? ` Postponed until ${text(untilLabel(c.until))}.`
            : ''
      const holdText = c.holds > 0 ? ` Holds up ${plural(c.holds, 'item')}.` : ''
      lines.push(li(`${punctuate(text(c.title))}${reasonText}${holdText}`))
    }
  }

  if (summary.due.length > 0) {
    lines.push(heading(DUE_HEADING))
    for (const item of summary.due) lines.push(li(`${punctuate(text(item.title))} ${dueSentence(item.due_at, new Date(input.window.now))}`))
  }

  // Progress per plan/group
  if (summary.measured.length > 0) {
    lines.push(heading('Progress'))
    for (const fig of summary.measured) {
      const extras: string[] = []
      if (fig.counts.active > 0) extras.push(`${fig.counts.active} in progress`)
      if (fig.counts.stuck > 0) extras.push(`${fig.counts.stuck} stuck`)
      if (fig.stage === 'closing') extras.push('ready to close')
      const suffix = extras.length > 0 ? `, ${extras.join(', ')}` : ''
      const diffNote =
        fig.differs && fig.checklist && fig.tracked
          ? `. Checklist and items differ: ${fig.checklist.done} and ${fig.tracked.done} of ${fig.tracked.total}`
          : ''
      lines.push(
        li(
          `${text(fig.piece.title)}: ${formatPct(fig.unit.done, fig.unit.total)} (${fig.unit.done} of ${fig.unit.total})${suffix}${diffNote}`,
        ),
      )
    }
  }

  // Closed in period
  if (summary.closedInPeriod.length > 0) {
    lines.push(heading(closedHeading(input.window)))
    for (const plan of summary.closedInPeriod) {
      const left = plan.left_open > 0 ? ` (${plural(plan.left_open, 'item')} left open)` : ''
      lines.push(li(`${text(plan.name)}${left}`))
    }
  }

  // Next
  const nextItems = summary.measured
    .flatMap((fig) => fig.piece.next.map((item) => ({ item, pieceTitle: fig.piece.title })))
    .sort((a, b) => a.item.priority - b.item.priority || b.item.unblocks - a.item.unblocks)
    .slice(0, 5)
  if (nextItems.length > 0) {
    lines.push(heading('Next'))
    for (const { item } of nextItems) {
      lines.push(li(text(item.title)))
    }
  }

  lines.push('', 'Percentages count items, not hours, and are rounded down.')
  return lines.join('\n')
}
