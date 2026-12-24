// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsProvider } from '../../contexts/SettingsContext'
import { demoAgentAppsReport } from '../../demo/agentApps'
import type { AgentApp, AgentAppsReport } from '../../bindings'
import type { EnvironmentId } from '../../lib/agentEnvironments/types'
import { PROJECT, button, cleanup, click, queryButton, renderApp } from '../gitnexus/__tests__/harness'
import { SettingsDialog } from '../settings/SettingsDialog'
import { AgentEnvironmentsPage } from './AgentEnvironmentsPage'
import { useGuideStore } from './guideState'
import { OpenInMenu } from './OpenInMenu'

type Handler = (args: Record<string, unknown>) => unknown

const ISSUE = { id: 'h-1', title: 'Fix "it" & more', assignee: null as string | null, description: 'PRIVATE' }
const PROMPT = 'Please look at Beads issue h-1. Its title is: "Fix "it" & more"\n\nRead the issue first, with BeadSpec+’s tools or with: bd show h-1'

function render(on: EnvironmentId[], handlers: Record<string, Handler> = {}, issue = ISSUE, page = true) {
  return renderApp(
    <SettingsProvider>
      {page && <AgentEnvironmentsPage />}
      <SettingsDialog />
      <OpenInMenu issue={issue} project={PROJECT} />
    </SettingsProvider>,
    {
      'plugin:store|load': () => 1,
      'plugin:store|get': ({ key }) => (key === 'settings' ? [{ agentEnvironments: on }, true] : [null, false]),
      find_agent_apps: ({ apps }) => demoAgentAppsReport(apps as AgentApp[]),
      get_github_repository: () => 'acme/app',
      ...handlers,
    },
  )
}

const OWN = ['find_agent_apps', 'get_github_repository', 'open_in_agent_app']
const ownCalls = (calls: { command: string }[]) => calls.map(call => call.command).filter(name => OWN.includes(name))
const text = () => document.body.textContent ?? ''

beforeEach(() => {
  useGuideStore.setState({ page: 'herdr' })
})
afterEach(() => cleanup())

describe('agent environments', () => {
  it('are off at first: no call and no "Open in", even while reading a guide', async () => {
    const { calls } = await render([])
    expect(queryButton('Open in')).toBeUndefined()
    for (const name of ['T3 Code', 'Paseo', 'Herdr', 'Rex', 'Paradev', 'OpenChamber', 'Orca']) {
      await click(button(`Guide for ${name}`))
      expect(text()).toContain('Not tested')
      expect(text()).toContain('2026-12-23')
      expect(text()).toContain('None of this was tried in a running copy')
    }
    expect(ownCalls(calls)).toEqual([])
  })

  it('look for the one environment that was asked for', async () => {
    const { argsOf } = await render([])
    await click(button('Guide for Rex'))
    await click(button('Look for Rex'))
    expect(argsOf('find_agent_apps')).toEqual([{ targetPath: PROJECT, apps: ['rex'] }])
    expect(text()).toContain('A program with this name that BeadSpec+ does not recognise as Rex')
  })

  it('says that another program called orca was found, and not started', async () => {
    const report: AgentAppsReport = {
      places: [{
        kind: 'local', label: 'This computer', os: 'linux', error: null,
        apps: [{ app: 'orca', state: 'not_recognised', path: '/usr/bin/orca', version: null }],
      }],
      mcp_program: null,
    }
    await render(['orca'], { find_agent_apps: () => report })
    await click(button('Guide for Orca, switched On'))
    expect(text()).toContain('Another program called orca, such as the screen reader of GNOME. BeadSpec+ did not start it.')
    expect(text()).toContain('Nobody at Orca has reviewed them')
  })

  it('switching one on offers it for issues and keeps the choice', async () => {
    const { argsOf } = await render([])
    await click(button('Guide for Paseo'))
    await click(button('Use Paseo with BeadSpec+'))
    expect(queryButton('Open in')).toBeDefined()
    const saved = argsOf('plugin:store|set').filter(args => args.key === 'settings').pop()
    expect(saved?.value).toMatchObject({ agentEnvironments: ['paseo'] })
  })

  it('shows both programs called Herdr as different things', async () => {
    await render([])
    await click(button('Guide for Herdr'))
    const row = () => document.querySelector('[data-testid="support-gascity_runs"]')?.textContent
    expect(row()).toContain('Works with limits')
    await click(button('Herdr desktop app'))
    expect(row()).toContain('Does not work')
    expect(text()).toContain('brew install --cask herdr-app')
  })

  it('puts the path of the MCP server into the steps', async () => {
    const report: AgentAppsReport = { places: [], mcp_program: 'C:\\Apps\\beadspec-mcp.exe' }
    await render(['openchamber'], { find_agent_apps: () => report })
    await click(button('Guide for OpenChamber, switched On'))
    expect(text()).toContain('"command": ["C:\\\\Apps\\\\beadspec-mcp.exe"]')
    await click(button('Guide for T3 Code'))
    expect(text()).toContain('Replace beadspec-mcp with its full path')
  })

  it('says when a computer could not be reached', async () => {
    const report: AgentAppsReport = {
      places: [{ kind: 'ssh', label: 'SSH host: build', os: 'linux', error: 'The search did not finish.', apps: [] }],
      mcp_program: null,
    }
    await render(['paseo'], { find_agent_apps: () => report })
    await click(button('Guide for Paseo, switched On'))
    expect(text()).toContain('The search did not finish.')
    expect(text()).not.toContain('Not found')
  })
})

describe('links between pages', () => {
  it('leads to the page that sets up the coding agents', async () => {
    await render([])
    await click(button('Set up coding agents'))
    expect(document.querySelector('[role="dialog"] [aria-current=page]')?.textContent).toBe('Coding agents')
  })

  it('leads from "Open in" to the guide', async () => {
    await render(['paradev'])
    await click(button('Open in'))
    await click(button('Why not Paradev?'))
    expect(document.querySelector('[role="dialog"] [data-testid="environment-paradev"]')).not.toBeNull()
  })
})

describe('"Open in" for an issue', () => {
  it('shows the whole text, then opens exactly that as a draft', async () => {
    const { argsOf } = await render(['t3code'], {}, ISSUE, false)
    await click(button('Open in'))
    expect(document.querySelector('[data-testid="prompt-preview"]')?.textContent).toBe(PROMPT)
    expect(text()).toContain('acme/app')
    expect(argsOf('open_in_agent_app')).toEqual([])
    await click(button('Open a draft in T3 Code'))
    expect(argsOf('open_in_agent_app')).toEqual([
      { agentApp: 't3code', request: { kind: 'draft', prompt: PROMPT, repository: 'acme/app' } },
    ])
  })

  it('opens folders, and explains where nothing can be opened', async () => {
    const { calls, argsOf } = await render(['paseo', 'paradev'], {}, ISSUE, false)
    await click(button('Open in'))
    expect(ownCalls(calls)).not.toContain('get_github_repository')
    expect(queryButton('Why not Paradev?')).toBeDefined()
    await click(button('Open the folder in Paseo'))
    expect(argsOf('open_in_agent_app')).toEqual([{ agentApp: 'paseo', request: { kind: 'folder', path: PROJECT } }])
  })

  it('makes a worktree in Orca for an issue, and says that no agent starts', async () => {
    const { argsOf } = await render(['orca'], {}, ISSUE, false)
    await click(button('Open in'))
    expect(text()).toContain('A new worktree, without an agent.')
    await click(button('Create a worktree in Orca'))
    expect(argsOf('open_in_agent_app')).toEqual([{ agentApp: 'orca', request: { kind: 'worktree', path: PROJECT, issue: 'h-1' } }])
  })

  it('opens the OpenCode session that has the issue', async () => {
    const { argsOf } = await render(['openchamber'], {}, { ...ISSUE, assignee: 'opencode:ses_4f2A' }, false)
    await click(button('Open in'))
    await click(button('Open the session in OpenChamber'))
    expect(argsOf('open_in_agent_app')).toEqual([{ agentApp: 'openchamber', request: { kind: 'session', id: 'ses_4f2A' } }])
  })
})
