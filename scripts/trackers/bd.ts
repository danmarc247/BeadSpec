// Runs the real bd against a mock server, and makes sure that it cannot reach anything else.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { requireProgram } from '../test-data/tools.ts'
import { MOCK_TOKEN, type TrackerId, type TrackerMock } from './mock.ts'

export interface BdSettings {
  /** Settings for `bd config set`. */
  config: Record<string, string>
  /** Environment of the bd process. It holds the credential, and confirms the address in the settings. */
  env: Record<string, string>
}

/** What bd needs to use a mock server instead of the real service. */
export function bdSettings(id: TrackerId, endpoint: string): BdSettings {
  switch (id) {
    case 'linear': return {
      config: {
        // The variable alone is not enough: bd would then contact api.linear.app.
        'linear.api_endpoint': endpoint,
        'linear.team_id': '11111111-1111-4111-8111-111111111111',
        'linear.state_map.backlog': 'open',
        'linear.state_map.unstarted': 'open',
        'linear.state_map.started': 'in_progress',
        'linear.state_map.completed': 'closed',
      },
      env: { LINEAR_API_KEY: MOCK_TOKEN, LINEAR_API_ENDPOINT: endpoint },
    }
    case 'jira': return {
      config: { 'jira.url': endpoint, 'jira.project': 'HRB' },
      env: { JIRA_API_TOKEN: MOCK_TOKEN, JIRA_USERNAME: 'maya@harbor.example', JIRA_URL: endpoint },
    }
    case 'github': return {
      config: { 'github.url': endpoint, 'github.owner': 'harbor-example', 'github.repo': 'harbor' },
      env: { GITHUB_TOKEN: MOCK_TOKEN, GITHUB_API_URL: endpoint },
    }
    case 'gitlab': return {
      config: { 'gitlab.url': endpoint, 'gitlab.project_id': '4201' },
      env: { GITLAB_TOKEN: MOCK_TOKEN, GITLAB_URL: endpoint },
    }
  }
}

export interface NetworkGuard {
  origin: string
  /** Hosts that a program tried to reach through the proxy. */
  attempts: string[]
  close: () => Promise<void>
}

/** A proxy that refuses everything. Programs that use it reach this computer only, whatever their settings say. */
export async function startNetworkGuard(): Promise<NetworkGuard> {
  const attempts: string[] = []
  const server = createServer((request, response) => {
    attempts.push(request.url ?? '')
    response.writeHead(403).end()
  })
  server.on('connect', (request, socket) => {
    attempts.push(request.url ?? '')
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  })
  await new Promise<void>((done, failed) => {
    server.once('error', failed)
    server.listen(0, '127.0.0.1', done)
  })
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    attempts,
    close: () => new Promise((done, failed) => {
      server.close(error => (error ? failed(error) : done()))
      server.closeAllConnections()
    }),
  }
}

/** Leaves out proxies and the settings and credentials of every issue tracker that bd knows. */
const FOREIGN = /^(linear|jira|github|gh|gitlab|gl|ado|azure|notion)_|_proxy$/i

export function guardedEnv(base: NodeJS.ProcessEnv, guard: Pick<NetworkGuard, 'origin'>): NodeJS.ProcessEnv {
  const kept = Object.entries(base).filter(([name]) => !FOREIGN.test(name))
  // Go never uses a proxy for 127.0.0.1, so the mocks stay reachable.
  return { ...Object.fromEntries(kept), HTTP_PROXY: guard.origin, HTTPS_PROXY: guard.origin }
}

export interface BdProject {
  project: string
  /** From createTestData: an isolated home folder. */
  env: NodeJS.ProcessEnv
  guard: NetworkGuard
}

export interface BdResult {
  /** Null if bd was stopped after `timeout`. */
  code: number | null
  stdout: string
  stderr: string
}

/** Runs bd without blocking, because the mock server is in this process. */
export function runBd({ project, env, guard }: BdProject, args: string[], { extra = {}, timeout = 120_000 }: { extra?: Record<string, string>; timeout?: number } = {}): Promise<BdResult> {
  const bd = requireProgram('bd', 'https://github.com/gastownhall/beads')
  return new Promise((done, failed) => {
    const child = spawn(bd, args, {
      cwd: project, env: { ...guardedEnv(env, guard), ...extra }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout,
      // `bd github` and `bd gitlab` ignore SIGTERM while they wait for an answer. That can take minutes.
      killSignal: 'SIGKILL',
    })
    let [stdout, stderr] = ['', '']
    child.stdout.setEncoding('utf8').on('data', (text: string) => { stdout += text })
    child.stderr.setEncoding('utf8').on('data', (text: string) => { stderr += text })
    child.on('error', failed)
    child.on('close', code => done({ code, stdout, stderr }))
  })
}

/** Writes the settings for a mock server to the project. */
export async function connect(target: BdProject, mock: Pick<TrackerMock, 'id' | 'endpoint'>) {
  // A mistake here must stop before bd sends anything.
  if (new URL(mock.endpoint).hostname !== '127.0.0.1') throw new Error(`${mock.endpoint} is not on this computer`)
  for (const [key, value] of Object.entries(bdSettings(mock.id, mock.endpoint).config)) {
    const { code, stderr } = await runBd(target, ['config', 'set', key, value])
    if (code !== 0) throw new Error(`bd config set ${key} failed: ${stderr}`)
  }
}

/** Links the beads of the sample project to their issues, as if they had been synced before. */
export async function linkBeads(target: BdProject, mock: Pick<TrackerMock, 'issues' | 'urlOf'>, extraArgs: string[] = []) {
  for (const { bead, number } of mock.issues()) {
    if (!bead) continue
    const { code, stderr } = await runBd(target, ['update', bead, '--external-ref', mock.urlOf(number), ...extraArgs])
    if (code !== 0) throw new Error(`bd update ${bead} failed: ${stderr}`)
  }
}

/** Runs `bd <tracker> ...` against a mock server. */
export function runTracker(target: BdProject, mock: TrackerMock, args: string[], options: { token?: string; timeout?: number } = {}): Promise<BdResult> {
  const { env } = bdSettings(mock.id, mock.endpoint)
  const extra = Object.fromEntries(Object.entries(env).map(([name, value]) => [name, value === MOCK_TOKEN ? options.token ?? value : value]))
  return runBd(target, [mock.id, ...args], { extra, timeout: options.timeout })
}
