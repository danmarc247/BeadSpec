import { useId, useState } from 'react'
import { addDays, addMonths, format } from 'date-fns'
import { PUT_OFF_NOTE } from '../../lib/needs-you/words'
import { fieldClass } from '../filters/fieldClass'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { dayOf } from './useNeedActions'

/** Choose the day on which an item comes back. */
export function PutOffMenu({ disabled, loading, onChoose }: { disabled: boolean; loading: boolean; onChoose: (day: string) => void }) {
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState('')
  const field = useId()
  const today = new Date()
  const tomorrow = dayOf(addDays(today, 1))
  const isValid = /^\d{4}-\d\d-\d\d$/.test(day) && day >= tomorrow
  const choose = (chosen: string) => {
    setOpen(false)
    setDay('')
    onChoose(chosen)
  }
  const presets = [
    { label: 'Tomorrow', date: addDays(today, 1) },
    { label: 'In a week', date: addDays(today, 7) },
    { label: 'In a month', date: addMonths(today, 1) },
  ]

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" disabled={disabled} loading={loading} leadingIcon={<Icon name="CalendarClock" size="sm" />}>Put off until…</Button>
      </Popover.Trigger>
      {open && (
        <Popover.Content align="end" aria-label="Put off until" className="w-72 max-w-[calc(100vw-2rem)] p-3">
          <div className="flex flex-col">
            {presets.map(({ label, date }) => (
              <Button key={label} variant="ghost" className="justify-between" onClick={() => choose(dayOf(date))}>
                {label}
                <span className="text-xs font-normal text-(--color-fg-muted)">{format(date, 'EEE, MMM d')}</span>
              </Button>
            ))}
          </div>
          <form
            className="mt-2 flex items-end gap-2 border-t border-(--color-border) pt-3"
            onSubmit={event => { event.preventDefault(); if (isValid) choose(day) }}
          >
            <div className="min-w-0 flex-1">
              <label htmlFor={field} className="mb-1 block text-xs text-(--color-fg)">Another day</label>
              <input
                id={field} type="date" min={tomorrow} max="9999-12-31" value={day} onChange={event => setDay(event.target.value)}
                className={`${fieldClass} w-full scheme-dark in-data-[theme=light]:scheme-light`}
              />
            </div>
            <Button type="submit" disabled={!isValid}>Put off</Button>
          </form>
          <p className="mt-3 text-xs text-(--color-fg-muted)">{PUT_OFF_NOTE}</p>
        </Popover.Content>
      )}
    </Popover.Root>
  )
}
