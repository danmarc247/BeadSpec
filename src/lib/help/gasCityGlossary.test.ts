import { expect, it } from 'vitest'
import { GLOSSARY, searchGlossary } from './gasCityGlossary'

it('finds terms by name, by other words and by meaning', () => {
  expect(searchGlossary('')).toHaveLength(GLOSSARY.length)
  expect(searchGlossary('molecule').map(term => term.id)).toEqual(['run'])
  expect(searchGlossary('CRON')[0].id).toBe('order')
  expect(searchGlossary('convoy')[0].id).toBe('convoy')
  expect(searchGlossary('bead convoy').map(term => term.id)).toContain('sling')
  expect(searchGlossary('nothing like this')).toEqual([])
})
