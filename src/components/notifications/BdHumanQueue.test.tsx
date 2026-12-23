// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../../hooks/useProject'
import { useTextDrafts } from '../../stores/textDrafts'
import { button, cleanupApps, click, findButton, mockCommands, press, renderApp, settle, textarea, type } from '../../test/renderApp'
// Recorded from `bd human list --json` (bd 1.4.1).
import recorded from '../../test/fixtures/bd-human-list.json'
import { useToastStore } from '../ui/useToast'
import { BdHumanQueueChip } from './BdHumanQueue'

const [THIRD, , RULE] = recorded

/** Stands in for bd: the waiting issues, and an error to answer with. */
let waiting: Array<{ id: string }>
let failWith: string | null
let hold: Promise<void> | null
let calls: ReturnType<typeof mockCommands>

async function openQueue() {
  const app = await renderApp(<BdHumanQueueChip />)
  await settle()
  await click(button(/decisions?$/))
  return app
}

const sent = (command: string) => calls.filter(call => call.command === command).map(call => call.args)
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? ''

/** The buttons of the issue under test. */
async function answerRule() {
  await openQueue()
  await click(button('Answer'))
}

beforeEach(() => {
  localStorage.clear()
  useTextDrafts.setState({ drafts: {} })
  useToastStore.setState({ toasts: [] })
  useProjectStore.setState({ activeProject: '/repo' })
  waiting = [RULE]
  failWith = null
  hold = null
  const close = async ({ issueId }: Record<string, unknown>) => {
    await hold
    if (failWith) throw failWith
    waiting = waiting.filter(issue => issue.id !== issueId)
    return ''
  }
  calls = mockCommands({
    // bd prints null when nothing is waiting.
    bd_human_list: () => JSON.stringify(waiting.length ? waiting : null),
    bd_human_respond: close,
    bd_human_dismiss: close,
    lookup_symbols: () => [],
  })
})

afterEach(async () => {
  await cleanupApps()
  useProjectStore.setState({ activeProject: null })
})

describe('the list', () => {
  it('shows the question from the issue description', async () => {
    await openQueue()
    expect(document.body.textContent).toContain('Pick an overlap rule')
    expect(document.body.textContent).toContain('Two berths can overlap by 15 minutes. Allow it?')
  })

  it('says that answering closes the issue', async () => {
    await openQueue()
    expect(document.body.textContent).toContain('Answering adds your answer as a comment and closes the issue.')
  })

  it('shows nothing when no decision is waiting', async () => {
    waiting = []
    const { host } = await renderApp(<BdHumanQueueChip />)
    await settle()
    expect(host.textContent).toBe('')
  })
})

describe('answering', () => {
  it('keeps the answer on screen until bd has accepted it', async () => {
    let release = () => {}
    hold = new Promise(resolve => { release = resolve })
    await answerRule()
    await type(textarea(), '- use 15 minutes')
    await click(button('Send and close issue'))
    expect(sent('bd_human_respond')).toEqual([{ projectId: '/repo', issueId: RULE.id, text: '- use 15 minutes' }])
    expect(textarea().value).toBe('- use 15 minutes')
    expect(textarea().readOnly).toBe(true)

    await act(async () => release())
    await settle()
    expect(document.querySelector('textarea')).toBeNull()
    expect(findButton(/decision/)).toBeUndefined()
    expect(useToastStore.getState().toasts[0].message).toBe(`Answer sent. ${RULE.id} is closed.`)
  })

  it('keeps the text, shows the error and retries when sending fails', async () => {
    failWith = 'bd exited 1: database is locked'
    await answerRule()
    await type(textarea(), 'Allow it')
    await press(textarea(), 'Enter')
    expect(textarea().value).toBe('Allow it')
    expect(textarea().readOnly).toBe(false)
    expect(alertText()).toContain('database is locked')

    failWith = null
    await click(button('Try again'))
    expect(sent('bd_human_respond').map(args => args.text)).toEqual(['Allow it', 'Allow it'])
    expect(waiting).toEqual([])
  })

  it.each([
    ['Answer', 'Send and close issue'],
    ['Close without answering', 'Close issue'],
  ])('reports a failure of "%s" when the list was closed in the meantime', async (start, confirm) => {
    let release = () => {}
    hold = new Promise(resolve => { release = resolve })
    failWith = 'bd exited 1: database is locked'
    await openQueue()
    await click(button(start))
    if (start === 'Answer') await type(textarea(), 'Allow it')
    await click(button(confirm))
    await click(button(/decisions?$/))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    await act(async () => release())
    await settle()
    const messages = useToastStore.getState().toasts.map(toast => toast.message)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain(RULE.id)
    expect(messages[0]).toContain('database is locked')

    await click(button(/decisions?$/))
    expect(alertText()).toContain('database is locked')
  })

  it('sends one answer only, however often Enter is pressed', async () => {
    hold = new Promise(() => {})
    await answerRule()
    await type(textarea(), 'Allow it')
    await press(textarea(), 'Enter')
    await press(textarea(), 'Enter')
    expect(sent('bd_human_respond')).toHaveLength(1)
  })

  it('does not send while an input method is composing', async () => {
    await answerRule()
    await type(textarea(), 'にほん')
    await press(textarea(), 'Enter', { isComposing: true })
    expect(sent('bd_human_respond')).toEqual([])
  })

  it('keeps typed text when the list is closed and opened again', async () => {
    const app = await openQueue()
    await click(button('Answer'))
    await type(textarea(), 'Half an ans')
    await app.unmount()
    await openQueue()
    expect(textarea().value).toBe('Half an ans')
  })

  it('keeps typed text when the issue is closed somewhere else', async () => {
    waiting = [THIRD, RULE]
    const { client } = await openQueue()
    await act(async () => useTextDrafts.getState().setDraft(`answer\n/repo\n${RULE.id}`, 'Allow it'))
    waiting = [THIRD]
    await act(async () => client.invalidateQueries())
    await settle()
    expect(document.body.textContent).toContain('no longer waits for a decision')
    expect(document.body.textContent).toContain('Allow it')
    await click(button('Discard my text'))
    expect(document.body.textContent).not.toContain('no longer waits for a decision')
  })
})

describe('closing without an answer', () => {
  it('asks first', async () => {
    await openQueue()
    await click(button('Close without answering'))
    expect(sent('bd_human_dismiss')).toEqual([])
    expect(document.activeElement).toBe(button('Keep it open'))
    await click(button('Keep it open'))
    expect(sent('bd_human_dismiss')).toEqual([])

    await click(button('Close without answering'))
    await click(button('Close issue'))
    expect(sent('bd_human_dismiss')).toEqual([{ projectId: '/repo', issueId: RULE.id }])
    expect(waiting).toEqual([])
  })

  it('keeps the issue in the list when closing fails', async () => {
    failWith = 'bd exited 1: database is locked'
    await openQueue()
    await click(button('Close without answering'))
    await click(button('Close issue'))
    expect(document.body.textContent).toContain('Pick an overlap rule')
    expect(alertText()).toContain('The issue was not closed: bd exited 1: database is locked')
  })
})
