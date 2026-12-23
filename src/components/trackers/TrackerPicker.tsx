import { useRef, type KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'
import { TRACKER_KINDS, TRACKERS } from '../../lib/trackers/trackers'
import type { TrackerChoice } from '../../stores/trackerSettings'
import { Button } from '../ui/Button'

const CHOICES: Array<{ value: TrackerChoice; label: string }> = [
  { value: 'none', label: 'None' },
  ...TRACKER_KINDS.map(kind => ({ value: kind, label: TRACKERS[kind].name })),
]
const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

export function TrackerPicker({ value, onChange }: { value: TrackerChoice; onChange: (value: TrackerChoice) => void }) {
  const group = useRef<HTMLDivElement>(null)

  function onKeyDown(event: KeyboardEvent) {
    const step = STEPS[event.key]
    if (!step) return
    event.preventDefault()
    const next = (CHOICES.findIndex(choice => choice.value === value) + step + CHOICES.length) % CHOICES.length
    onChange(CHOICES[next].value)
    group.current?.querySelectorAll('button')[next]?.focus()
  }

  return (
    // Radio buttons share one stop for the Tab key, so the arrow keys belong to the group.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div ref={group} role="radiogroup" aria-label="Issue tracker" onKeyDown={onKeyDown} className="flex flex-wrap gap-1.5">
      {CHOICES.map(choice => {
        const isChosen = choice.value === value
        return (
          <Button
            key={choice.value}
            role="radio"
            aria-checked={isChosen}
            tabIndex={isChosen ? 0 : -1}
            onClick={() => onChange(choice.value)}
            className={cn(isChosen && 'border-(--color-accent-border) bg-(--color-accent-subtle) text-(--color-accent-text) hover:bg-(--color-accent-subtle)')}
          >
            {choice.label}
          </Button>
        )
      })}
    </div>
  )
}
