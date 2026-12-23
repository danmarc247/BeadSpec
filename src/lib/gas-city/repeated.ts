/** The newest message, and the same one from before, newest first. */
export interface Repeated<T> {
  key: string
  newest: T
  earlier: T[]
}

interface Sent {
  /** What must be the same besides the subject, such as sender and receiver. */
  between: readonly (string | null)[]
  subject: string
  at: string | null
  id: string
}

/**
 * Puts messages with the same people and subject together. An agent that is started again and
 * again writes the same mail each time. Without a subject, nothing says that two are the same.
 */
export function groupRepeated<T>(messages: readonly T[], read: (message: T) => Sent): Repeated<T>[] {
  const groups = new Map<string, T[]>()
  const time = (message: T) => Date.parse(read(message).at ?? '') || 0
  for (const message of [...messages].sort((a, b) => time(b) - time(a))) {
    const { between, subject, id } = read(message)
    const name = subject.trim().replace(/\s+/g, ' ').toLowerCase()
    const key = JSON.stringify(name && name !== '(no subject)' ? [...between, name] : [id])
    groups.set(key, [...(groups.get(key) ?? []), message])
  }
  return [...groups].map(([key, [newest, ...earlier]]) => ({ key, newest, earlier }))
}

export const timesText = (count: number) => count === 2 ? 'twice' : `${count} times`
