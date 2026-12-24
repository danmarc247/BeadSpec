// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { closeChangePrompt, openProjectPrompt } from '../../../stores/changePrompt'
import { cleanupApps, click, mockCommands, renderApp, settle, type } from '../../../test/renderApp'
import { ChangePromptDialog } from '../ChangePromptDialog'

const PROJECT = '/projects/harbor'
const prompt = () => document.querySelector('[data-testid=change-prompt]')!.textContent
const kind = (value: string) => document.querySelector<HTMLInputElement>(`input[name=prompt-kind][value="${value}"]`)!

afterEach(async () => { await act(async () => closeChangePrompt()); await cleanupApps() })

describe('the prompts of a project', () => {
  it('takes an idea or a request along, and keeps the texts apart', async () => {
    mockCommands({})
    await renderApp(<ChangePromptDialog />)
    await act(async () => openProjectPrompt(PROJECT))
    await settle()
    expect(kind('propose').checked).toBe(true)
    await type(document.querySelector('textarea')!, 'Show tide times')
    expect(prompt()).toContain('Show tide times')
    await click(kind('ask'))
    expect(prompt()).not.toContain('Show tide times')
    await type(document.querySelector('textarea')!, 'What is next?')
    expect(prompt()).toContain('What is next?')
    await click(kind('onboard'))
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('names the changes that are archived together', async () => {
    mockCommands({})
    await renderApp(<ChangePromptDialog />)
    await act(async () => openProjectPrompt(PROJECT, 'bulk-archive', ['tides', 'boats']))
    await settle()
    expect(kind('bulk-archive').checked).toBe(true)
    expect(prompt()).toContain('tides')
    expect(prompt()).toContain('boats')
  })
})
