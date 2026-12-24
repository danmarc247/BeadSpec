import { useMemo } from 'react'
import { diffSequence } from '../../lib/openspec/diff'

/** The stored version next to the typed one, with the words marked that the typed one does not have. */
export function OtherVersion({ mine, other }: { mine: string; other: string }) {
  const runs = useMemo(() => markNew(mine, other), [mine, other])
  return (
    <div className="mb-2">
      <h4 className="mb-1 text-xs text-(--color-fg-muted)">Now in the issue</h4>
      {/* Without a tab stop the keyboard could not scroll it. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div tabIndex={0} role="group" aria-label="The other version" className="max-h-64 overflow-y-auto rounded-md border border-(--color-border) bg-(--color-surface) p-3 font-mono text-sm leading-relaxed whitespace-pre-wrap text-(--color-fg) select-text [overflow-wrap:anywhere]">
        {other === '' ? <span className="font-sans text-(--color-fg-muted)">Empty</span> : runs.map(({ isNew, text }, i) =>
          isNew ? <mark key={i} className="rounded-sm bg-(--color-accent-subtle) text-(--color-fg)">{text}</mark> : <span key={i}>{text}</span>)}
      </div>
      <h4 className="mt-3 mb-1 text-xs text-(--color-fg-muted)">Your text</h4>
    </div>
  )
}

function markNew(mine: string, other: string): Array<{ isNew: boolean; text: string }> {
  const words = (text: string) => text.match(/\s+|\S+/g) ?? []
  const runs: Array<{ isNew: boolean; text: string }> = []
  for (const step of diffSequence(words(mine), words(other), word => word)) {
    if (step.side === 'removed') continue
    const isNew = step.side === 'added'
    const last = runs[runs.length - 1]
    if (last?.isNew === isNew) last.text += step.after
    else runs.push({ isNew, text: step.after })
  }
  return runs
}
