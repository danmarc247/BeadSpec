import { describe, expect, it } from 'vitest'
import type { FormulaVariable } from '../../bindings'
import { optionsOf, startValues, valueNotes, valueProblem } from './formulaForm'

const variable = (facts: Partial<FormulaVariable> = {}): FormulaVariable => ({
  name: 'berth', description: '', default: null, choices: [], pattern: null, kind: 'text', required: false, declared: true, ...facts,
})

describe('startValues', () => {
  it('starts with the defaults, and keeps what was typed before', () => {
    const variables = [variable({ name: 'berth', required: true }), variable({ name: 'days', default: '14' }), variable({ name: 'season', default: 'spring' })]
    expect(startValues(variables, {})).toEqual({ berth: '', days: '14', season: 'spring' })
    // The formula may have changed since: a value that no variable takes is dropped.
    expect(startValues(variables, { berth: 'A7', season: '', old: 'x' })).toEqual({ berth: 'A7', days: '14', season: '' })
  })

  it('drops a kept value that is no longer one of the choices', () => {
    const season = variable({ name: 'season', default: 'spring', choices: ['spring', 'autumn'] })
    expect(startValues([season], { season: 'winter' })).toEqual({ season: 'spring' })
  })
})

describe('valueProblem', () => {
  it('asks for a value only where bd needs one', () => {
    expect(valueProblem(variable({ required: true }), ' ')).toBe('A value is needed.')
    expect(valueProblem(variable(), '')).toBeNull()
    expect(valueProblem(variable({ default: '14', kind: 'number' }), '')).toBeNull()
  })

  it('checks whole numbers, which bd accepts in any form', () => {
    const days = variable({ kind: 'number' })
    for (const good of ['14', '0', '-3', '+7']) expect(valueProblem(days, good)).toBeNull()
    for (const bad of ['many', '1.5', '1e3', '7 days']) expect(valueProblem(days, bad)).toBe('Enter a whole number.')
  })

  it('checks the pattern like bd: it may match any part of the value', () => {
    expect(valueProblem(variable({ pattern: '^[A-Z][0-9]+$' }), 'a7')).toBe('This does not have the format ^[A-Z][0-9]+$')
    expect(valueProblem(variable({ pattern: '^[A-Z][0-9]+$' }), 'A7')).toBeNull()
    expect(valueProblem(variable({ pattern: '[0-9]' }), 'berth 7')).toBeNull()
  })

  it('leaves a pattern to bd that this browser reads differently or not at all', () => {
    for (const pattern of ['(?i)^berth$', '^[[:alpha:]]+$', '\\Aberth\\z', '(?P<n>x)']) {
      expect(valueProblem(variable({ pattern }), '7')).toBeNull()
    }
  })
})

describe('optionsOf', () => {
  it('offers the choices, and an empty one where a value can be missing', () => {
    expect(optionsOf(variable({ choices: ['spring', 'autumn'], default: 'spring' }))).toEqual([
      { value: 'spring', label: 'spring' }, { value: 'autumn', label: 'autumn' },
    ])
    expect(optionsOf(variable({ choices: ['a'], required: true }))?.[0]).toEqual({ value: '', label: 'Choose…' })
    expect(optionsOf(variable({ choices: ['a'] }))?.[0]).toEqual({ value: '', label: 'No value' })
  })

  it('offers yes and no, and a default that is written in another way', () => {
    expect(optionsOf(variable({ kind: 'yes_no', default: 'false' }))).toEqual([{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }])
    expect(optionsOf(variable({ kind: 'yes_no', default: '1' }))?.map(option => option.value)).toEqual(['1', 'true', 'false'])
  })

  it('is null for a value that is typed', () => {
    expect(optionsOf(variable())).toBeNull()
  })
})

describe('valueNotes', () => {
  it('says what an empty field means and which format is needed', () => {
    expect(valueNotes(variable({ required: true, pattern: '^A' }), '')).toBe('Format: ^A')
    expect(valueNotes(variable({ default: '14', kind: 'number' }), '14')).toBe('Whole number.')
    expect(valueNotes(variable({ default: '14', kind: 'number' }), '')).toBe('Whole number. If empty, 14 is used.')
    expect(valueNotes(variable({ name: 'signer', declared: false }), '')).toBe('The formula does not explain this value. If empty, the issues contain {{signer}}.')
  })
})
