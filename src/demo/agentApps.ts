import type { AgentApp, AgentAppFinding, AgentAppsReport } from '../bindings'
import { fail } from './ipc'
import { demoInstallOf } from './tools'

/** A Mac with some of the programs. Herdr was only used before, and one `rex` is another program. */
const FOUND: AgentAppFinding[] = [
  { app: 't3code', state: 'found', ...demoInstallOf('t3code') },
  { app: 'paseo', state: 'found', path: '/Applications/Paseo.app', version: '0.22.4' },
  { app: 'herdr_terminal', state: 'found', ...demoInstallOf('herdr') },
  { app: 'herdr_desktop', state: 'used_before', path: '/Users/maya/.config/herdr-app', version: null },
  { app: 'rex', state: 'not_recognised', path: '/usr/local/bin/rex', version: null },
  { app: 'openchamber', state: 'found', path: '/Applications/OpenChamber.app', version: '2.11.2' },
  { app: 'orca', state: 'found', ...demoInstallOf('orca') },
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
