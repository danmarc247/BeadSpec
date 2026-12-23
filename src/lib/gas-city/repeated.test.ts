import { describe, expect, it } from 'vitest'
import { groupRepeated } from './repeated'

const mail = (id: string, from: string, subject: string, minute: number | null) =>
  ({ id, from, subject, at: minute === null ? null : `2026-12-23T07:${minute}:00Z` })
const group = (messages: Array<ReturnType<typeof mail>>) =>
  groupRepeated(messages, message => ({ between: [message.from], ...message }))
    .map(({ newest, earlier }) => [newest.id, ...earlier.map(message => message.id)])

describe('repeated mail', () => {
  it('is one entry with the newest first, whatever order it came in', () => {
    expect(group([
      mail('a', 'codex', 'BLOCKED: Cannot commit', 41), mail('b', 'mayor', 'Which one?', 45),
      mail('c', 'codex', ' blocked:  cannot commit', 48), mail('d', 'codex', 'BLOCKED: Cannot commit', 44),
    ])).toEqual([['c', 'd', 'a'], ['b']])
  })
  it('keeps other senders and other subjects apart', () => {
    expect(group([mail('a', 'codex', 'Blocked', 42), mail('b', 'mayor', 'Blocked', 41), mail('c', 'codex', 'Blocked again', 40)])).toHaveLength(3)
  })
  it('never calls messages without a subject the same', () => {
    expect(group([mail('a', 'codex', '', 42), mail('b', 'codex', ' ', 41), mail('c', 'codex', '(no subject)', 40), mail('d', 'codex', '(no subject)', null)])).toHaveLength(4)
  })
})
