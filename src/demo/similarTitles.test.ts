import { expect, it } from 'vitest'
import { similarTitles } from './similarTitles'

const issue = (id: string, title: string, status = 'open') => ({ id, title, status })
const ids = (title: string, issues: ReturnType<typeof issue>[]) => similarTitles(title, issues).map(({ id }) => id)

it('finds issues that share most words, open ones first', () => {
  expect(ids('Reject overlapping reservation', [
    issue('H-1', 'Overlapping reservations: reject them', 'closed'),
    issue('H-2', 'Overlapping reservations: reject them'),
    issue('H-3', 'Reservation page is slow on tablets in the harbour office'),
    issue('H-4', 'Paint the office'),
  ])).toEqual(['H-2', 'H-1'])
})

it('stays quiet for titles that say too little', () => {
  expect(ids('Bug', [issue('H-1', 'Bug')])).toEqual([])
})
