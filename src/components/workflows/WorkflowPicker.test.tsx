// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkflowPicker, resetWorkflowSetupState } from './WorkflowPicker'

let root: Root | null = null
let host: HTMLDivElement | null = null

afterEach(() => {
  if (root) {
    act(() => root!.unmount())
    root = null
  }
  host?.remove()
  host = null
  resetWorkflowSetupState()
})

function renderPicker(props: Partial<Parameters<typeof WorkflowPicker>[0]> = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  const onClose = vi.fn()
  const onConfirm = vi.fn()
  const onInstallCheckFiles = vi.fn()
  act(() => {
    root!.render(
      <WorkflowPicker
        project="/demo/harbor"
        onClose={props.onClose ?? onClose}
        onConfirm={props.onConfirm ?? onConfirm}
        onInstallCheckFiles={props.onInstallCheckFiles ?? onInstallCheckFiles}
        {...props}
      />,
    )
  })
  return { onClose, onConfirm, onInstallCheckFiles }
}

const dialog = () => document.querySelector<HTMLElement>('[data-tour="workflow-picker"]')!
const buttonByText = (label: string) =>
  [...dialog().querySelectorAll('button')].find(btn => btn.textContent?.trim() === label)!

describe('WorkflowPicker', () => {
  it('checks required project files and only adds them after explicit confirmation', async () => {
    const { onConfirm, onInstallCheckFiles } = renderPicker()

    expect(dialog().textContent).toContain('.gc/scripts/checks/')
    expect(dialog().textContent).toContain('schemas/build')
    expect(dialog().textContent).toContain('2 missing')
    expect(onInstallCheckFiles).not.toHaveBeenCalled()
    expect(buttonByText('Use workflow').disabled).toBe(true)

    act(() => { buttonByText('Add check files…').click() })
    expect(onInstallCheckFiles).not.toHaveBeenCalled()
    expect(dialog().textContent).toContain('Add .gc/scripts/checks/ and schemas/build to this project?')

    await act(async () => { buttonByText('Confirm adding files').click() })
    expect(onInstallCheckFiles).toHaveBeenCalledTimes(1)
    expect(onInstallCheckFiles).toHaveBeenCalledWith('/demo/harbor', ['.gc/scripts/checks/', 'schemas/build'])
    expect(dialog().textContent).toContain('Ready')
    expect(buttonByText('Use workflow').disabled).toBe(false)

    act(() => { buttonByText('Use workflow').click() })
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onConfirm.mock.calls[0][0]).toMatchObject({
      packId: 'superpowers',
      formula: 'superpowers-development',
      scope: 'issue',
    })
  })

  it('hides unsafe pr-pipeline formulas in the formula selector', () => {
    renderPicker()
    const prRadio = [...dialog().querySelectorAll<HTMLButtonElement>('[role=radio]')]
      .find(el => el.textContent?.includes('PR Pipeline'))!
    act(() => { prRadio.click() })

    const options = [...dialog().querySelectorAll<HTMLOptionElement>('#workflow-pr-formula option')]
      .map(option => option.value)
    expect(options).toEqual(['mol-pr-start', 'mol-pr-blast-radius', 'mol-pr-review', 'mol-pr-ship'])
    expect(options).not.toContain('mol-pr-triage')
    expect(options).not.toContain('mol-pr-from-issue')
  })
})
