import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import type { DiffLine, DiffRun } from '../../lib/openspec/diff'
import type { RequirementView, ScenarioView } from '../../lib/openspec/review'
import { Chip } from './parts'

const STYLES: Record<DiffRun['style'], string> = {
  plain: '',
  strong: 'font-semibold',
  em: 'italic',
  code: 'rounded-sm bg-(--color-surface-hi) px-0.5 font-mono text-[0.92em]',
}
// Added text is underlined and removed text is struck through, so colour is not the only sign.
const ADDED = 'rounded-sm [del+&]:ml-1 bg-(--color-success)/20 text-(--color-fg) underline decoration-(--color-success) decoration-1 underline-offset-[3px]'
const REMOVED = 'rounded-sm bg-(--color-danger)/15 text-(--color-fg-muted) line-through decoration-(--color-danger)'

function Run({ run: { side, style, text } }: { run: DiffRun }) {
  if (side === 'added') return <ins className={cn(STYLES[style], ADDED)}>{text}</ins>
  if (side === 'removed') return <del className={cn(STYLES[style], REMOVED)}>{text}</del>
  return style === 'plain' ? text : <span className={STYLES[style]}>{text}</span>
}

function Line({ line, runs }: DiffLine) {
  const content = runs.map((run, i) => <Run key={i} run={run} />)
  if (line.kind === 'code') {
    return <div className="overflow-x-auto whitespace-pre bg-(--color-surface-hi)/60 px-3 font-mono text-xs leading-5 first:rounded-t last:rounded-b">{runs.length ? content : ' '}</div>
  }
  if (line.kind === 'bullet') {
    return (
      <div className="flex gap-2 py-0.5" style={{ paddingLeft: line.depth * 16 }}>
        <span className="min-w-3 flex-shrink-0 text-(--color-fg-subtle)">{line.marker ?? '•'}</span>
        <span className="min-w-0">{content}</span>
      </div>
    )
  }
  return <p className="py-1 first:pt-0 last:pb-0">{content}</p>
}

export const Lines = ({ lines }: { lines: DiffLine[] }) => lines.map((line, i) => <Line key={i} {...line} />)

function Steps({ lines }: { lines: DiffLine[] }) {
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 gap-y-1">
      {lines.map(({ line, runs }, i) => (
        <div key={i} className="contents">
          <span className="pt-[3px] text-right text-[11px] font-semibold uppercase leading-4 tracking-wide text-(--color-fg-subtle)">
            {line.keyword}
          </span>
          <span className="min-w-0 break-words">{runs.map((run, j) => <Run key={j} run={run} />)}</span>
        </div>
      ))}
    </div>
  )
}

const SIDES: Record<ScenarioView['side'], ReactNode> = {
  same: null,
  added: <Chip tone="success">New</Chip>,
  removed: <Chip tone="danger">Removed</Chip>,
  changed: <Chip tone="info">Changed</Chip>,
}

function ScenarioBlock({ scenario, aside, children }: { scenario: ScenarioView; aside?: ReactNode; children?: ReactNode }) {
  return (
    <li className="group/example border-l-2 border-(--color-border) py-0.5 pl-3">
      <div className="mb-1 flex min-h-6 items-center gap-2">
        <h4 className={cn('text-sm font-medium text-(--color-fg)', scenario.side === 'removed' && 'line-through decoration-(--color-danger)')}>
          {scenario.oldName && <><Run run={{ side: 'removed', style: 'plain', text: scenario.oldName }} /> </>}
          {scenario.name}
        </h4>
        {SIDES[scenario.side]}
        {aside}
      </div>
      {scenario.lines.length > 0
        ? <Steps lines={scenario.lines} />
        : <p className="text-(--color-fg-subtle)">This example has no steps.</p>}
      {children}
    </li>
  )
}

interface RequirementTextProps {
  view: RequirementView
  /** Extra controls beside the name of an example. */
  scenarioAside?: (scenario: ScenarioView) => ReactNode
  /** Content below an example, such as comments. */
  scenarioFooter?: (scenario: ScenarioView) => ReactNode
}

/** The rule and the examples of a requirement, with changes marked. */
export function RequirementText({ view, scenarioAside, scenarioFooter }: RequirementTextProps) {
  return (
    <div className="space-y-3 text-sm leading-6 text-(--color-fg)">
      {view.rule.length > 0 && <div><Lines lines={view.rule} /></div>}
      {view.scenarios.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium text-(--color-fg-subtle)">{view.scenarios.length === 1 ? 'Example' : 'Examples'}</p>
          <ul className="space-y-3">
            {view.scenarios.map((scenario, i) => (
              <ScenarioBlock key={i} scenario={scenario} aside={scenarioAside?.(scenario)}>{scenarioFooter?.(scenario)}</ScenarioBlock>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
