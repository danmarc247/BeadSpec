import { memo } from 'react'
import type { DiffHunk, DiffLine, FilePatch } from '../../bindings'
import { cn } from '../../lib/cn'

/** Characters that change how a line reads without being seen: direction marks and zero-width ones. */
const HIDDEN = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g

export function visibleText(text: string): string {
  return text
    .replace(HIDDEN, char => `⟨U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`)
    .replace(/\r/g, '␍')
}

const KINDS: Record<DiffLine['kind'], { sign: string; label: string; bar: string; text: string }> = {
  context: { sign: '', label: '', bar: 'border-transparent', text: 'text-(--color-fg-muted)' },
  added: { sign: '+', label: 'Added', bar: 'border-(--color-success)', text: 'text-(--color-success-fg)' },
  removed: { sign: '−', label: 'Removed', bar: 'border-(--color-danger)', text: 'text-(--color-danger-fg)' },
}

function hunkTitle(hunk: DiffHunk): string {
  const newLines = hunk.lines.filter(line => line.kind !== 'removed').length
  if (newLines === 0) return `Removed at line ${hunk.old_start}`
  return newLines === 1 ? `Line ${hunk.new_start}` : `Lines ${hunk.new_start}–${hunk.new_start + newLines - 1}`
}

export const PatchView = memo(({ patch }: { patch: FilePatch }) => (
  <table className="mt-2 w-full border-collapse font-mono text-xs leading-5">
    <thead className="sr-only">
      <tr><th scope="col">Old line</th><th scope="col">New line</th><th scope="col">Change</th><th scope="col">Text</th></tr>
    </thead>
    {patch.hunks.map(hunk => (
      <tbody key={`${hunk.old_start}:${hunk.new_start}`}>
        <tr>
          <th
            colSpan={4} scope="rowgroup" data-hunk tabIndex={-1}
            className="border-y border-(--color-border) bg-(--color-surface) px-(--gutter) py-1 text-left font-normal text-(--color-fg-subtle) focus-visible:outline-offset-[-2px]"
          >
            <span className="font-sans tabular-nums">{hunkTitle(hunk)}</span>
            {hunk.heading && <span className="ml-3 [overflow-wrap:anywhere]">{visibleText(hunk.heading)}</span>}
          </th>
        </tr>
        {hunk.lines.map((line, i) => <Line key={i} line={line} />)}
      </tbody>
    ))}
  </table>
))
PatchView.displayName = 'PatchView'

function Line({ line }: { line: DiffLine }) {
  const kind = KINDS[line.kind]
  const number = 'w-px pr-2 text-right align-top text-2xs leading-5 tabular-nums text-(--color-fg-subtle) select-none'
  return (
    <tr data-line>
      <td className={cn(number, 'border-l-2 pl-2', kind.bar)}>{line.old_line}</td>
      <td className={number}>{line.new_line}</td>
      <td className={cn('w-4 text-center align-top select-none', kind.text)}>
        {kind.sign && <><span aria-hidden>{kind.sign}</span><span className="sr-only">{kind.label}</span></>}
      </td>
      <td className="pr-(--gutter) align-top whitespace-pre-wrap text-(--color-fg) [overflow-wrap:anywhere] [tab-size:4]">
        {visibleText(line.text)}
        {line.cut_chars > 0 && <span className="font-sans text-(--color-fg-subtle)"> … {line.cut_chars.toLocaleString()} more characters</span>}
        {line.no_newline && <span className="block font-sans text-2xs text-(--color-fg-subtle) select-none">No line break at the end of the file</span>}
      </td>
    </tr>
  )
}
