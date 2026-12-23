import { expect, it } from 'vitest'
import { searchWords, similarTitles } from './similarTitles'

const issue = (id: string, title: string) => ({ id, title, status: 'open', score: 1 })

it('finds issues that share most words, whatever their order and form', () => {
  const found = similarTitles('Reject overlapping reservation', [
    issue('H-1', 'Overlapping reservations: reject them'),
    issue('H-1', 'Overlapping reservations: reject them'),
    issue('H-2', 'Reservation page is slow on tablets in the harbour office'),
    issue('H-3', 'Paint the office'),
  ])
  expect(found.map(({ id }) => id)).toEqual(['H-1'])
})

it('stays quiet for titles that say too little', () => {
  expect(similarTitles('Bug', [issue('H-1', 'Bug')])).toEqual([])
  expect(searchWords('Fix the reservations page for tablets')).toEqual(['reservations', 'tablets', 'page'])
})
