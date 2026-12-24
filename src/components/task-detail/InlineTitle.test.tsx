// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { detailOf, HARBOR } from '../../test/app'
import { act } from 'react'
import { cleanupApps, click, mockCommands, renderApp, settle, type } from '../../test/renderApp'
import { InlineTitle } from './InlineTitle'

afterEach(cleanupApps)

const task = detailOf(HARBOR.tasks[0])
const field = () => document.querySelector<HTMLInputElement>('input')!
const press = (key: string) => act(async () => { field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })

async function edit(text: string) {
  await click(document.querySelector('h1 button')!)
  await type(field(), text)
}

it('saves the title with Enter and leaves it alone with Escape', async () => {
  const calls = mockCommands({ update_task_field: () => null })
  await renderApp(<InlineTitle task={task} project="/repo" />)
  await edit('Another title')
  await press('Escape')
  expect(field()).toBeNull()
  expect(calls.filter(call => call.command === 'update_task_field')).toEqual([])

  await edit('  Another title ')
  await press('Enter')
  await settle()
  expect(calls.find(call => call.command === 'update_task_field')?.args).toMatchObject({ field: 'title', value: 'Another title' })
  expect(field()).toBeNull()
})

it('keeps the typed title when saving fails', async () => {
  mockCommands({ update_task_field: () => { throw 'database is locked' } })
  await renderApp(<InlineTitle task={task} project="/repo" />)
  await edit('Another title')
  await press('Enter')
  await settle()
  expect(field().value).toBe('Another title')
  expect(document.activeElement).toBe(field())
})

it('does not take the focus from another field when saving fails late', async () => {
  let fail = () => {}
  mockCommands({ update_task_field: () => new Promise((_, reject) => { fail = () => reject('database is locked') }) })
  await renderApp(<><InlineTitle task={task} project="/repo" /><textarea /></>)
  await edit('Another title')
  const elsewhere = document.querySelector('textarea')!
  await act(async () => elsewhere.focus())
  await act(async () => fail())
  await settle()
  expect(field().value).toBe('Another title')
  expect(document.activeElement).toBe(elsewhere)
})
