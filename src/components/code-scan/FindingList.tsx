import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { FindingLevel, ScannedFinding } from '../../bindings'
import { cn } from '../../lib/cn'
import { importable, ruleIds, scanRows, selectionOf, toggled, type ScanRow } from '../../lib/code-scan/groups'
import { statusLabel } from '../../lib/status'
import { VirtualList, type VirtualListHandle } from '../openspec/VirtualList'
import { Button } from '../ui/Button'
import { Icon, type IconName } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { PriorityChip } from '../ui/PriorityChip'
import { useToast } from '../../stores/toasts'
import { countText } from '../filters/countText'
import { LEVELS, scanFilters } from './scanFilters'

/** With more findings the rules start closed, so that the list can be seen as a whole. */
const OPEN_UP_TO = 100

const LEVEL_ICONS: Record<FindingLevel, IconName> = { error: 'CircleX', warning: 'TriangleAlert', note: 'Info' }

interface FindingListProps {
  /** After filtering, in the order to show. */
  findings: ScannedFinding[]
  selected: ReadonlySet<string>
  disabled: boolean
  onSelect: (selected: Set<string>) => void
  onOpenIssue: (id: string) => void
}

/** Findings by rule and file. Up and Down move, Space selects, Left and Right close and open a rule. */
export function FindingList({ findings, selected, disabled, onSelect, onOpenIssue }: FindingListProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => (findings.length > OPEN_UP_TO ? ruleIds(findings) : new Set()))
  const rows = useMemo(() => scanRows(findings, closed), [findings, closed])
  const [current, setCurrent] = useState<string | null>(null)
  const at = Math.max(0, rows.findIndex(row => row.id === current))
  const list = useRef<VirtualListHandle>(null)
  const frame = useRef<HTMLDivElement>(null)
  // Set by a key: the row may have to be scrolled into the list before it can take the focus.
  const wantsFocus = useRef(false)

  useEffect(() => {
    if (!wantsFocus.current) return
    wantsFocus.current = false
    list.current?.scrollTo(at)
    const id = requestAnimationFrame(() => frame.current?.querySelector<HTMLElement>(`[data-row="${at}"]`)?.focus())
    return () => cancelAnimationFrame(id)
  }, [at, current])

  const setOpen = (rule: string, open: boolean) => setClosed(before => {
    const next = new Set(before)
    if (open) next.delete(rule)
    else next.add(rule)
    return next
  })

  const onKeyDown = (event: KeyboardEvent) => {
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + 10, PageUp: at - 10, Home: 0, End: rows.length - 1 }[event.key]
    if (to !== undefined) {
      event.preventDefault()
      const next = rows[Math.max(0, Math.min(to, rows.length - 1))].id
      if (next === rows[at].id) return
      wantsFocus.current = true
      setCurrent(next)
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const rule = rows.slice(0, at + 1).reverse().find(row => row.kind === 'rule')
    if (!rule) return
    setOpen(rule.id, event.key === 'ArrowRight')
    if (rule.id !== rows[at].id && event.key === 'ArrowLeft') {
      wantsFocus.current = true
      setCurrent(rule.id)
    }
  }

  const free = importable(findings)
  const all = selectionOf(findings, selected)
  return (
    <div ref={frame} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-(--color-border) px-5 py-2">
        <label htmlFor="all-findings" className="flex items-center gap-2.5 text-sm text-(--color-fg)">
          <Check id="all-findings" state={all} disabled={disabled || free.length === 0} onChange={() => onSelect(toggled(findings, selected))} />
          Select all {free.length.toLocaleString('en')}
        </label>
        <Button size="xs" variant="ghost" onClick={() => setClosed(closed.size > 0 ? new Set() : ruleIds(findings))}>
          {closed.size > 0 ? 'Open all rules' : 'Close all rules'}
        </Button>
      </div>
      <VirtualList
        ref={list}
        className="min-h-0 flex-1 px-5"
        label="Findings"
        count={rows.length}
        itemKey={i => `${rows[i].kind} ${rows[i].id}`}
        estimate={i => (rows[i].kind === 'finding' ? 52 : 34)}
        render={i => (
          <Row
            row={rows[i]}
            index={i}
            isCurrent={i === at}
            selected={selected}
            disabled={disabled}
            onFocus={() => setCurrent(rows[i].id)}
            onKeyDown={onKeyDown}
            onSelect={found => onSelect(toggled(found, selected))}
            onOpen={setOpen}
            onOpenIssue={onOpenIssue}
          />
        )}
      />
    </div>
  )
}

interface CheckProps {
  id?: string
  state: 'all' | 'some' | 'none'
  disabled?: boolean
  onChange: () => void
  label?: string
  index?: number
  isCurrent?: boolean
  onFocus?: () => void
  onKeyDown?: (event: KeyboardEvent) => void
}

function Check({ id, state, disabled, onChange, label, index, isCurrent = true, onFocus, onKeyDown }: CheckProps) {
  return (
    <input
      id={id}
      type="checkbox"
      ref={element => { if (element) element.indeterminate = state === 'some' }}
      checked={state === 'all'}
      // Not `disabled`: the arrow keys also have to reach findings that have an issue.
      aria-disabled={disabled || undefined}
      aria-label={label}
      data-row={index}
      tabIndex={isCurrent ? 0 : -1}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onChange={() => { if (!disabled) onChange() }}
      className="h-4 w-4 shrink-0 accent-(--color-accent) aria-disabled:opacity-40"
    />
  )
}

interface RowProps {
  row: ScanRow
  index: number
  isCurrent: boolean
  selected: ReadonlySet<string>
  disabled: boolean
  onFocus: () => void
  onKeyDown: (event: KeyboardEvent) => void
  onSelect: (findings: ScannedFinding[]) => void
  onOpen: (rule: string, open: boolean) => void
  onOpenIssue: (id: string) => void
}

function Row({ row, index, isCurrent, selected, disabled, onFocus, onKeyDown, onSelect, onOpen, onOpenIssue }: RowProps) {
  const { toast } = useToast()
  const check = (findings: ScannedFinding[], label: string) => (
    <Check
      state={selectionOf(findings, selected)} disabled={disabled || importable(findings).length === 0} label={label}
      index={index} isCurrent={isCurrent} onFocus={onFocus} onKeyDown={onKeyDown} onChange={() => onSelect(findings)}
    />
  )
  const count = (findings: ScannedFinding[]) => <span className="shrink-0 text-xs tabular-nums text-(--color-fg-muted)">{findings.length.toLocaleString('en')}</span>

  if (row.kind === 'rule') {
    const { helpUrl, text, rule, isOpen } = row
    return (
      <div className={cn('flex min-h-8.5 items-center gap-2.5 py-1.5 text-sm', index > 0 && 'border-t border-(--color-border)')}>
        {check(row.findings, `Rule ${rule}, ${countText(row.findings.length, scanFilters.noun)}`)}
        <Button
          variant="ghost" size="xs" tabIndex={-1} aria-expanded={isOpen}
          className="h-auto min-w-0 flex-1 justify-start gap-1.5 px-1 py-0.5 text-left font-normal" onClick={() => onOpen(row.id, !isOpen)}
        >
          <Icon name={isOpen ? 'ChevronDown' : 'ChevronRight'} size="sm" className="shrink-0" />
          <span className="shrink-0 font-mono text-xs font-semibold text-(--color-fg)">{rule}</span>
          {text && <span className="truncate text-xs text-(--color-fg-muted)">{text}</span>}
        </Button>
        {helpUrl && (
          <IconButton size="sm" label={`About the rule ${rule}`} onClick={() => { openUrl(helpUrl).catch(() => toast('Could not open the browser')) }}>
            <Icon name="ExternalLink" size="sm" />
          </IconButton>
        )}
        {count(row.findings)}
      </div>
    )
  }
  if (row.kind === 'file') {
    return (
      <div className="flex min-h-7 items-center gap-2.5 py-1 pl-7">
        {check(row.findings, `${row.file}, ${countText(row.findings.length, scanFilters.noun)}`)}
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-(--color-fg-muted)" title={row.file}>{row.file}</span>
        {count(row.findings)}
      </div>
    )
  }
  const { finding, issue } = row.finding
  const level = LEVELS.find(({ value }) => value === finding.level)!.label
  return (
    <div className="flex items-start gap-2.5 py-1.5 pl-14 text-sm">
      <span className="mt-0.5 flex">{check([row.finding], `${finding.message}, ${finding.file ?? 'no file'}${finding.line ? `, line ${finding.line}` : ''}`)}</span>
      <Icon
        name={LEVEL_ICONS[finding.level]} size="sm" role="img" aria-label={level}
        className={cn('mt-1 shrink-0', finding.level === 'error' ? 'text-(--color-danger)' : 'text-(--color-fg-muted)')}
      />
      <div className="min-w-0 flex-1">
        <p className={cn('break-words', issue ? 'text-(--color-fg-muted)' : 'text-(--color-fg)')}>{finding.message}</p>
        {(finding.line || finding.code) && (
          <p className="truncate font-mono text-xs text-(--color-fg-subtle)" title={finding.code ?? undefined}>
            {[finding.line, finding.code].filter(Boolean).join('  ')}
          </p>
        )}
      </div>
      {issue
        ? <Button variant="link" size="xs" className="shrink-0" onClick={() => onOpenIssue(issue.id)}>{issue.id} · {statusLabel(issue.status)}</Button>
        : <PriorityChip value={finding.priority} className="mt-0.5" />}
    </div>
  )
}
