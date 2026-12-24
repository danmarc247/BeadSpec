import { describe, expect, it } from 'vitest'
import { orderVariables, readArguments } from './orderArguments'

describe('arguments of an order', () => {
  it('combines what the order declares with the inputs of its formula', () => {
    const input = { name: 'depth', description: 'How far', required: false, default_value: '1', choices: ['1', '2'] }
    expect(orderVariables([{ name: 'scope', description: null, required: true }], [input])).toEqual([
      { name: 'scope', description: null, required: true, default_value: null, choices: [] }, input,
    ])
    expect(orderVariables([{ name: 'depth', description: null, required: true }], [input]))
      .toEqual([{ ...input, required: true, default_value: null }])
  })

  it('reads lines and names the one that is wrong', () => {
    expect(readArguments('a=1\n\n b = x=y ')).toEqual({ vars: { a: '1', b: 'x=y' }, problem: null })
    expect(readArguments('a=1\nb c').problem).toContain('b c')
    expect(readArguments('=x').problem).not.toBeNull()
  })
})
