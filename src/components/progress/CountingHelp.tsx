import { Popover } from '../ui/Popover'
import { Button } from '../ui/Button'
import { COUNTING_RULES, GLOSSARY } from '../../lib/progress/words'

export function CountingHelp() {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0 text-xs underline decoration-(--color-accent-border) underline-offset-4 progress-print-hide"
        >
          How this is counted
        </Button>
      </Popover.Trigger>
      <Popover.Content
        align="start"
        // It holds only text, and must scroll with the keyboard too.
        tabIndex={0}
        aria-label="How progress is counted"
        className="w-[min(28rem,calc(100vw-2rem))] p-4 text-sm"
      >
        <h3 className="text-sm font-semibold text-(--color-fg)">How progress is counted</h3>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-(--color-fg-muted)">
          {COUNTING_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>

        <h4 className="mt-4 border-t border-(--color-border) pt-3 text-xs font-semibold uppercase tracking-wide text-(--color-fg-subtle)">
          Words on this page
        </h4>
        <dl className="mt-2 space-y-1.5 text-xs">
          {GLOSSARY.map((entry) => (
            <div key={entry.term} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2">
              <dt className="font-medium text-(--color-fg)">{entry.term}</dt>
              <dd className="text-(--color-fg-muted)">{entry.explanation}</dd>
            </div>
          ))}
        </dl>
      </Popover.Content>
    </Popover.Root>
  )
}
