import type { CityEventRow } from '../../../bindings'
import type { IconName } from '../../ui/Icon'

const SENTENCES: Record<string, (subject: string) => string> = {
  'order.fired': name => `Order ${name} started`,
  'order.completed': name => `Order ${name} finished`,
  'order.failed': name => `Order ${name} failed`,
  'order.skipped': name => `Order ${name} was skipped or only partly done`,
  'order.suppressed': name => `Order ${name} is on hold`,
  'session.woke': name => `${name} started`,
  'session.stopped': name => `${name} stopped`,
  'session.crashed': name => `${name} crashed`,
  'session.quarantined': name => `${name} kept failing, so Gas City stopped restarting it`,
  'session.drain_acked_with_assigned_work': name => `${name} stopped with work left`,
  'execution.step_stalled': () => 'An agent claimed a bead but did not start on it',
  'controller.started': () => 'The city started',
  'controller.stopped': () => 'The city stopped',
  'mail.sent': () => 'Mail sent',
  'mail.read': () => 'Mail read',
  'bead.created': id => `Bead ${id} created`,
  'bead.updated': id => `Bead ${id} changed`,
  'bead.closed': id => `Bead ${id} closed`,
  'convoy.created': () => 'Convoy created',
  'convoy.closed': () => 'Convoy finished',
}

const ICONS: Record<string, IconName> = {
  order: 'CalendarClock',
  session: 'Bot',
  controller: 'Building2',
  mail: 'Mail',
  bead: 'CircleDot',
  convoy: 'Truck',
  execution: 'Workflow',
}

/** One event in words. Unknown kinds keep their name, so a newer gc loses nothing. */
export function eventText({ kind, subject }: Pick<CityEventRow, 'kind' | 'subject'>): string {
  const sentence = SENTENCES[kind]
  if (sentence) return sentence(subject ?? 'without a name')
  const words = kind.replace(/[._]/g, ' ')
  const text = words.charAt(0).toUpperCase() + words.slice(1)
  return subject ? `${text}: ${subject}` : text
}

export function eventIcon({ kind, failure }: Pick<CityEventRow, 'kind' | 'failure'>): IconName {
  return failure ? 'TriangleAlert' : ICONS[kind.split('.')[0]] ?? 'Dot'
}
