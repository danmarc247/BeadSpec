import type { AgentApp, AgentAppFinding, AgentAppsReport } from '../bindings'
import { fail } from './ipc'

/** A Mac with some of the programs. Herdr was only used before, and one `rex` is another program. */
const FOUND: AgentAppFinding[] = [
  { app: 't3code', state: 'found', path: '/Users/dev/.local/bin/t3', version: '0.1.17' },
  { app: 'paseo', state: 'found', path: '/Applications/Paseo.app', version: '0.22.4' },
  { app: 'herdr_terminal', state: 'found', path: '/opt/homebrew/bin/herdr', version: '0.9.5' },
  { app: 'herdr_desktop', state: 'used_before', path: '/Users/dev/.config/herdr-app', version: null },
  { app: 'rex', state: 'not_recognised', path: '/usr/local/bin/rex', version: null },
  { app: 'openchamber', state: 'found', path: '/Applications/OpenChamber.app', version: '2.11.2' },
  { app: 'orca', state: 'found', path: '/usr/local/bin/orca', version: '1.4.321' },
]

export function demoAgentAppsReport(apps: AgentApp[]): AgentAppsReport {
  return {
    places: [{
      kind: 'demo',
      label: 'Demo computer (macOS)',
      os: 'macos',
      error: null,
      apps: FOUND.filter(finding => apps.includes(finding.app)),
    }],
    mcp_program: '/Applications/BeadSpec.app/Contents/MacOS/beadspec-mcp',
  }
}

export function createAgentAppHandlers() {
  return {
    findAgentApps: (_target: string | null, apps: AgentApp[]) => demoAgentAppsReport(apps),
    getGithubRepository: () => 'harbor-works/harbor',
    openInAgentApp: () => fail('This is the demo. Nothing is opened.'),
  }
}
