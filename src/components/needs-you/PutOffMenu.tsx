import { useState } from 'react'
import { dayAfter, putOffChoices } from '../../lib/issueChanges'
import { PUT_OFF_NOTE } from '../../lib/needs-you/words'
import { DayChoices } from '../shared/DayChoices'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Popover } from '../ui/Popover'

/** Choose the time or the day at which an item comes back. */
export function PutOffMenu({ disabled, loading, onChoose }: { disabled: boolean; loading: boolean; onChoose: (until: string) => void }) {
  const [open, setOpen] = useState(false)

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" disabled={disabled} loading={loading} leadingIcon={<Icon name="CalendarClock" size="sm" />}>Put off until…</Button>
      </Popover.Trigger>
      {open && (
        <DayChoices
          label="Put off until" choices={putOffChoices} min={dayAfter(new Date(), 1)} confirm="Put off" note={PUT_OFF_NOTE}
          onChoose={until => { setOpen(false); onChoose(until) }}
        />
      )}
    </Popover.Root>
  )
}
