import type { AgentRow, CityReminder } from '../../../bindings'

/** Splits reminders by agent. What belongs to no listed agent is under null. */
export function remindersByAgent(reminders: readonly CityReminder[], agents: readonly AgentRow[]): Map<string | null, CityReminder[]> {
  const found = new Map<string | null, CityReminder[]>()
  for (const reminder of reminders) {
    const agent = agents.find(({ session }) => session && (session.id === reminder.session_id || session.alias === reminder.agent))
      ?? agents.find(({ name, pool }) => name === reminder.agent || pool === reminder.agent)
    const key = agent?.name ?? null
    found.set(key, [...(found.get(key) ?? []), reminder])
  }
  return found
}

/** “2 reminders wait, 1 was not delivered” */
export function reminderSummary(reminders: readonly CityReminder[]): string {
  const failed = reminders.filter(({ state }) => state === 'failed').length
  const waiting = reminders.length - failed
  return [
    waiting > 0 && `${waiting} ${waiting === 1 ? 'reminder waits' : 'reminders wait'}`,
    failed > 0 && `${failed} ${failed === 1 ? 'reminder was' : 'reminders were'} not delivered`,
  ].filter(Boolean).join(', ')
}
