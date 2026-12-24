// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { FormulaEditor } from './FormulaEditor'

const original = 'formula = "review"\n'
const source = original + 'description = "Review the patch"\n'
const path = '/work/port'

async function open(save: () => unknown) {
  const calls = mockCommands({ read_city_formula_source: () => original, save_city_formula: save })
  const close = vi.fn()
  await renderApp(<FormulaEditor path={path} name="review" onClose={close} />)
  await settle()
  const field = document.querySelector('textarea')!
  expect(field.value).toBe(original)
  await type(field, source)
  return { calls, close, field }
}

afterEach(cleanupApps)

describe('editing a city-local formula', () => {
  it('only writes after confirmation and includes the original source for conflict detection', async () => {
    const { calls, close } = await open(() => null)
    await click(button('Review save…'))
    expect(calls.map(c => c.command)).toEqual(['read_city_formula_source'])
    await click(button('Confirm save'))
    expect(calls[1].args).toEqual({ cityPath: path, name: 'review', original, source })
    expect(close).toHaveBeenCalledOnce()
  })

  it('keeps the draft on validation failure and confirms discard', async () => {
    const { calls, close, field } = await open(() => { throw 'Missing parent formula' })
    await click(button('Review save…'))
    await click(button('Confirm save'))
    expect(document.body.textContent).toContain('Missing parent formula')
    expect(field.value).toBe(source)
    expect(findButton('Confirm save')).toBeUndefined()
    await click(button('Cancel'))
    expect(close).not.toHaveBeenCalled()
    await click(button('Discard changes'))
    expect(close).toHaveBeenCalledOnce()
    expect(calls.filter(c => c.command === 'save_city_formula')).toHaveLength(1)
  })
})

describe('a new formula', () => {
  it('is checked, and created without replacing an existing one', async () => {
    let problems = ['formula has no steps']
    const calls = mockCommands({ validate_city_formula: () => problems, save_city_formula: () => null })
    await renderApp(<FormulaEditor path={path} name={null} onClose={() => {}} />)
    expect(button('Check')).toHaveProperty('disabled', true)
    await type(document.querySelector('input')!, 'tidy-up')
    const field = document.querySelector('textarea')!
    expect(field.value).toContain('formula = "tidy-up"')
    await click(button('Check'))
    expect(document.querySelector('[role=alert]')!.textContent).toBe('formula has no steps')
    problems = []
    await click(button('Check'))
    expect(document.querySelector('[role=status]')!.textContent).toBe('No errors were found.')
    await click(button('Review save…'))
    await click(button('Confirm save'))
    expect(calls.pop()!.args).toEqual({ cityPath: path, name: 'tidy-up', original: null, source: field.value })
  })
})
