/** One and several, such as ['event', 'events']. */
export type Noun = readonly [one: string, several: string]

const number = new Intl.NumberFormat('en-US')

/** "340 events", or "12 of 340 events" with the number that is shown. */
export function countText(total: number, [one, several]: Noun, shown?: number): string {
  const all = `${number.format(total)} ${total === 1 ? one : several}`
  return shown === undefined ? all : `${number.format(shown)} of ${all}`
}
