import type { OrderRow } from '../../../bindings'

const UNITS: Record<string, string> = { s: 'second', m: 'minute', h: 'hour', d: 'day' }

/** "1m" as "minute", "30s" as "30 seconds", "1h30m" as "1 hour 30 minutes". */
function durationText(value: string): string | null {
  const parts = [...value.matchAll(/(\d+)([smhd])/g)]
  if (parts.length === 0 || parts.map(part => part[0]).join('') !== value) return null
  if (parts.length === 1 && parts[0][1] === '1') return UNITS[parts[0][2]]
  return parts.map(([, amount, unit]) => `${amount} ${UNITS[unit]}${amount === '1' ? '' : 's'}`).join(' ')
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Common schedules in words. Rare ones stay as they are, which is better than a wrong guess. */
function cronText(cron: string): string {
  const [minute, hour, day, month, weekday, ...rest] = cron.trim().split(/\s+/)
  const other = `On the schedule ${cron}`
  if (weekday === undefined || rest.length > 0 || day !== '*' || month !== '*') return other
  const everyMinutes = /^\*\/(\d+)$/.exec(minute)
  if (everyMinutes && hour === '*' && weekday === '*') return `Every ${everyMinutes[1]} minutes`
  if (!/^\d+$/.test(minute)) return other
  const everyHours = /^\*\/(\d+)$/.exec(hour)
  if (everyHours && minute === '0' && weekday === '*') return `Every ${everyHours[1]} hours`
  if (hour === '*' && weekday === '*') return `Every hour at ${minute.padStart(2, '0')} minutes past`
  if (!/^\d+$/.test(hour)) return other
  const time = `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
  if (weekday === '*') return `Every day at ${time}`
  if (weekday === '1-5') return `Monday to Friday at ${time}`
  return /^[0-7]$/.test(weekday) ? `Every ${DAYS[Number(weekday)]} at ${time}` : other
}

const EVENTS: Record<string, string> = {
  'bead.created': 'When a bead is created',
  'bead.updated': 'When a bead changes',
  'bead.closed': 'When a bead is closed',
}

export function whenText({ trigger, when }: Pick<OrderRow, 'trigger' | 'when'>): string {
  switch (trigger) {
    case 'cooldown': {
      const every = when && durationText(when)
      return every ? `Every ${every}` : `Every ${when ?? 'so often'}`
    }
    case 'cron': return when ? cronText(when) : 'On a schedule'
    case 'event': return when ? EVENTS[when] ?? `When ${when} happens` : 'When something happens'
    case 'condition': return 'When its check passes'
    case 'manual': return 'Only when you run it'
    default: return [trigger, when].filter(Boolean).join(' ') || 'Unknown'
  }
}

export function didFail({ last_outcome }: Pick<OrderRow, 'last_outcome'>): boolean {
  return last_outcome !== null && last_outcome !== 'success'
}
