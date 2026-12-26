// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanupApps, click, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { SessionStartHooksPanel } from './SessionStartHooksPanel'

afterEach(cleanupApps)

describe('SessionStartHooksPanel', () => {
  it('renders SessionStart hook configs for all agents and switches tabs cleanly', async () => {
    mockCommands({
      get_session_start_hook_configs: () => [
        {
          agent_id: 'claude',
          agent_name: 'Claude Code',
          config_path: '~/.claude/settings.json',
          format: 'json',
          snippet: '{ "hooks": { "SessionStart": [] } }',
          note: 'Claude hook note',
        },
        {
          agent_id: 'codex',
          agent_name: 'Codex',
          config_path: '~/.codex/hooks.json',
          format: 'json',
          snippet: '{ "SessionStart": [] }',
          note: 'Codex hook note',
        },
      ],
    })

    await renderApp(<SessionStartHooksPanel />)
    await settle()

    expect(document.body.textContent).toContain('SessionStart hooks (optional)')
    expect(document.body.textContent).toContain('~/.claude/settings.json')

    const codexTab = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      b => b.textContent?.includes('Codex'),
    )
    expect(codexTab).toBeDefined()
    await click(codexTab!)
    await settle()

    expect(document.body.textContent).toContain('~/.codex/hooks.json')
    expect(document.body.textContent).toContain('Codex hook note')
  })
})
