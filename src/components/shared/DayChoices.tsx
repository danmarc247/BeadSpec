import { useId, useState } from 'react'
import { formatUntil } from '../../lib/format/date'
import { isDay } from '../../lib/dueDate'
import type { NamedDay } from '../../lib/issueChanges'
import { fieldClass } from '../filters/fieldClass'
import { Button } from '../ui/Button'
import { Popover } from '../ui/Popover'

interface DayChoicesProps {
  label: string
  align?: 'start' | 'end'
  choices: (now: Date) => NamedDay[]
  /** The first day that can be entered. */
  min?: string
  /** On the button next to the entered day. */
  confirm: string
  /** Takes the date away. */
  remove?: { label: string; onRemove: () => void }
  note?: string
  onChoose: (day: string) => void
}

/** What a button for a date opens: days by name, and a field for any other one. */
export function DayChoices({ label, align = 'end', choices, min, confirm, remove, note, onChoose }: DayChoicesProps) {
  const [day, setDay] = useState('')
  const field = useId()
  const isValid = isDay(day) && (!min || day >= min)

  return (
    <Popover.Content align={align} aria-label={label} className="w-72 max-w-[calc(100vw-2rem)] p-3">
      <div className="flex flex-col">
        {choices(new Date()).map(({ name, until }, index) => (
          // Counted from the moment of the click: the list may have been open for a while.
          <Button key={name} variant="ghost" className="justify-between" onClick={() => onChoose(choices(new Date())[index].until)}>
            {name}
            <span className="text-xs font-normal text-(--color-fg-muted)">{formatUntil(until)}</span>
          </Button>
        ))}
      </div>
      <form
        className="mt-2 flex items-end gap-2 border-t border-(--color-border) pt-3"
        onSubmit={event => { event.preventDefault(); if (isValid) onChoose(day) }}
      >
        <div className="min-w-0 flex-1">
          <label htmlFor={field} className="mb-1 block text-xs text-(--color-fg)">Another day</label>
          <input
            id={field} type="date" min={min} max="9999-12-31" value={day} onChange={event => setDay(event.target.value)}
            className={`${fieldClass} w-full scheme-dark in-data-[theme=light]:scheme-light`}
          />
        </div>
        <Button type="submit" disabled={!isValid}>{confirm}</Button>
      </form>
      {remove && (
        <div className="mt-3 border-t border-(--color-border) pt-2">
          <Button variant="ghost" className="w-full justify-start" onClick={remove.onRemove}>{remove.label}</Button>
        </div>
      )}
      {note && <p className="mt-3 text-xs text-(--color-fg-muted)">{note}</p>}
    </Popover.Content>
  )
}
