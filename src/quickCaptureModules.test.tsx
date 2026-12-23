// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import QuickCaptureApp from './QuickCaptureApp'
import { cleanUp, mockBackend, render } from './test/render'

afterEach(cleanUp)

const LABELS = { branch: 'main', label_branch: 'branch:main', label_worktree: 'worktree:harbor', label_repo: 'repo:harbor' }

async function open(hasBeads: boolean, modules?: object) {
  vi.stubGlobal('localStorage', { getItem: () => modules ? JSON.stringify(modules) : null, setItem: () => {} })
  mockBackend({
    stored: { 'last-active-project': '/projects/harbor', settings: { theme: 'dark' } },
    handlers: {
      get_workspace_context: () => LABELS,
      detect_project_capabilities: () => ({
        has_beads: hasBeads, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [],
      }),
    },
  })
  await render(<QuickCaptureApp />)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  return document.body.textContent ?? ''
}

describe('Quick Capture', () => {
  it('shows the labels it adds, but not while Git details are hidden', async () => {
    expect(await open(true)).toContain('branch:main')
    await cleanUp()
    const managerText = await open(true, { enableGitCodeViews: false, preset: 'pm' })
    expect(managerText).toContain('Create Issue')
    expect(managerText).not.toContain('branch:')
  })

  it('offers no form in a project without Beads', async () => {
    const text = await open(false)
    expect(text).toContain('This project has no Beads')
    expect(text).not.toContain('Create Issue')
  })
})
