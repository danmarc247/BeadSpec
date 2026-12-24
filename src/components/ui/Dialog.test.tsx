// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanUp, render } from '../../test/render'
import { act } from 'react'
import { Dialog } from './Dialog'

let show: (name: 'first' | 'second' | null) => void

function Page() {
  const [open, setOpen] = useState<'first' | 'second' | null>(null)
  show = setOpen
  return (
    <>
      <input id="search" />
      <Dialog.Root open={open === 'first'}>
        <Dialog.Content aria-describedby={undefined}><Dialog.Header>First</Dialog.Header><input id="in-first" ref={field => field?.focus()} /></Dialog.Content>
      </Dialog.Root>
      <Dialog.Root open={open === 'second'}>
        <Dialog.Content aria-describedby={undefined}><Dialog.Header>Second</Dialog.Header><button id="in-second">OK</button></Dialog.Content>
      </Dialog.Root>
    </>
  )
}

const focused = () => document.activeElement?.id
const open = async (name: 'first' | 'second' | null) => {
  await act(async () => { show(name) })
  // Radix gives the focus back a moment after the dialog is gone.
  await act(async () => { await new Promise(done => setTimeout(done, 5)) })
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await render(<Page />)
  document.getElementById('search')!.focus()
})
afterEach(cleanUp)

it('gives the focus back when it closes, also when a field of the dialog took it at once', async () => {
  await open('first')
  expect(focused()).toBe('in-first')
  await open(null)
  expect(focused()).toBe('search')
})

it('goes back to the start when one dialog led to another', async () => {
  await open('first')
  await open('second')
  expect(focused()).toBe('in-second')
  await open(null)
  expect(focused()).toBe('search')
})

it('leaves the focus alone when something else took it', async () => {
  await render(<><Page /><input id="elsewhere" /></>)
  document.getElementById('search')!.focus()
  await open('first')
  await act(async () => { show(null) })
  document.getElementById('elsewhere')!.focus()
  await act(async () => { await new Promise(done => setTimeout(done, 5)) })
  expect(focused()).toBe('elsewhere')
})
