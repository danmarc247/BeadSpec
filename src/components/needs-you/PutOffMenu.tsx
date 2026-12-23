import { useId, useState } from 'react'
import { dayAfter, putOffChoices } from '../../lib/issueChanges'
import { formatUntil } from '../../lib/format/date'
import { PUT_OFF_NOTE } from '../../lib/needs-you/words'
import { fieldClass } from '../filters/fieldClass'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'

/** Choose the time or the day at which an item comes back. */
export function PutOffMenu({ disabled, loading, onChoose }: { disabled: boolean; loading: boolean; onChoose: (until: string) => void }) {
  const [open, setOpen] = useState(false)
  const [day, setDay] = useState('')
  const field = useId()
  const today = new Date()
  const tomorrow = dayAfter(today, 1)
  const isValid = /^\d{4}-\d\d-\d\d$/.test(day) && day >= tomorrow
  const choose = (chosen: string) => {
    setOpen(false)
    setDay('')
    onChoose(chosen)
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" disabled={disabled} loading={loading} leadingIcon={<Icon name="CalendarClock" size="sm" />}>Put off until…</Button>
      </Popover.Trigger>
      {open && (
        <Popover.Content align="end" aria-label="Put off until" className="w-72 max-w-[calc(100vw-2rem)] p-3">
          <div className="flex flex-col">
            {putOffChoices(today).map(({ name, until }, index) => (
              <Button key={name} variant="ghost" className="justify-between" onClick={() => choose(putOffChoices(new Date())[index].until)}>
                {name}
                <span className="text-xs font-normal text-(--color-fg-muted)">{formatUntil(until)}</span>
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
