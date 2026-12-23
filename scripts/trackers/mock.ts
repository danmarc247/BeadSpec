import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import type { SeedProject } from '../../test-data/seed.ts'
import { TRACKER_IDS, loadTrackers, type TrackerData, type TrackerId, type TrackerJson } from '../../test-data/trackers.ts'
import { asObject, type ApiCall, type ApiContext, type Reply, type TrackerApi } from './api.ts'
import { githubApi } from './github.ts'
import { gitlabApi } from './gitlab.ts'
import { jiraApi } from './jira.ts'
import { linearApi } from './linear.ts'
import { IssueStore, type IssueFields, type MockIssue } from './store.ts'

const HARBOR = resolve(import.meta.dirname, '../../test-data/harbor')
const APIS: Record<TrackerId, (context: ApiContext) => TrackerApi> = { linear: linearApi, jira: jiraApi, github: githubApi, gitlab: gitlabApi }

/** The only credential the mocks accept. It is no secret and works nowhere else. */
export const MOCK_TOKEN = 'harbor-mock-token'

export const FAULTS = ['wrong-token', 'rate-limit', 'server-error', 'timeout', 'malformed'] as const
export type Fault = (typeof FAULTS)[number]

export interface RecordedRequest {
  method: string
  path: string
  query: Record<string, string>
  body: unknown
  /** Whether the request had the right credential. The credential itself is never recorded. */
  authorized: boolean
  write: boolean
  /** Status of the reply, or null if there was none. */
  status: number | null
}

export interface TrackerMock {
  id: TrackerId
  /** Address of the server, with its folder if it has one. */
  origin: string
  /** Address to give to bd. */
  endpoint: string
  requests: RecordedRequest[]
  issues: () => MockIssue[]
  /** The issue of a bead in the sample project. */
  issueOf: (bead: string) => MockIssue
  /** Web address of an issue, in the form that bd stores in a bead. */
  urlOf: (number: number) => string
  /** Changes an issue as if somebody did it in the tracker. */
  edit: (number: number, fields: IssueFields) => MockIssue
  /** Makes the next `times` requests fail, or all until `reset`. */
  fail: (fault: Fault, times?: number) => void
  /** Restores the issues and forgets requests and failures. */
  reset: () => void
  close: () => Promise<void>
}

export interface MockOptions {
  /** 0 picks a free port. */
  port?: number
  /** Largest page the server returns, to test paging with few issues. */
  pageSize?: number
  /** GitHub Enterprise: web addresses do not contain "github.com". */
  enterprise?: boolean
  /** Jira Data Center: only a personal access token, and only version 2 of the API. */
  dataCenter?: boolean
  /** A folder that holds the whole server, such as `/gitlab`. Everything outside it is unknown. */
  folder?: string
  /** Another path or key of the project, such as one with subgroups. */
  project?: string
  /** The time that counts as now for the sample issues. */
  now?: number
}

export function readTrackers(now = Date.now()): TrackerData {
  const read = <T>(file: string): T => JSON.parse(readFileSync(resolve(HARBOR, file), 'utf8'))
  return loadTrackers(read<TrackerJson>('trackers.json'), read<SeedProject>('project.json'), now)
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks).toString()
}

function send(response: ServerResponse, { status, headers, body }: Reply) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers })
  response.end(body === undefined ? undefined : JSON.stringify(body))
}

function faultReply(fault: Exclude<Fault, 'timeout' | 'malformed'>, api: TrackerApi): Reply {
  switch (fault) {
    case 'wrong-token': return api.error(401, 'The credential is not valid')
    case 'server-error': return api.error(503, 'The service is not available')
    case 'rate-limit': return {
      ...api.error(429, 'API rate limit exceeded'),
      headers: { 'retry-after': '1', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 1) },
    }
  }
}

/** Starts a local server that behaves like one tracker, with the issues of the Harbor sample project. */
export async function startMock(id: TrackerId, { port = 0, pageSize = 100, enterprise = false, dataCenter = false, folder = '', project, now }: MockOptions = {}): Promise<TrackerMock> {
  const data = readTrackers(now)
  if (project) data.trackers[id].project.key = project
  const store = new IssueStore(id, data)
  const requests: RecordedRequest[] = []
  let fault: { kind: Fault; left: number } | null = null
  let api: TrackerApi

  function reset() {
    store.reset()
    requests.length = 0
    fault = null
  }
  function fail(kind: Fault, times = Infinity) {
    fault = times > 0 ? { kind, left: times } : null
  }
  function takeFault(): Fault | null {
    if (!fault) return null
    const { kind } = fault
    if (--fault.left <= 0) fault = null
    return kind
  }
  const mock: TrackerMock = {
    id, origin: '', endpoint: '', requests, reset, fail,
    issues: () => structuredClone(store.all()),
    issueOf(bead) {
      const issue = store.all().find(entry => entry.bead === bead)
      if (!issue) throw new Error(`No ${store.tracker.name} issue belongs to ${bead}`)
      return structuredClone(issue)
    },
    urlOf(number) {
      const issue = store.get(number)
      if (!issue) throw new Error(`The mock has no issue ${number}`)
      return api.webUrl(issue)
    },
    edit: (number, fields) => structuredClone(store.update(number, fields)),
    close: () => new Promise((done, failed) => {
      server.close(error => (error ? failed(error) : done()))
      server.closeAllConnections()
    }),
  }

  /** Lets programs in other languages do what the functions of `TrackerMock` do. */
  function control({ method, path, body }: ApiCall): Reply {
    const input = asObject(body)
    const action = `${method} ${path.slice('/_mock'.length)}`
    if (action === 'GET /requests') return { status: 200, body: requests }
    if (action === 'GET /issues') return { status: 200, body: store.all() }
    if (action === 'POST /reset') reset()
    else if (action === 'POST /fail') {
      const kind = FAULTS.find(name => name === input.fault)
      if (!kind) return { status: 400, body: { error: `"fault" must be one of: ${FAULTS.join(', ')}` } }
      fail(kind, typeof input.times === 'number' ? input.times : undefined)
    } else if (action === 'POST /edit') {
      if (!store.get(Number(input.number))) return { status: 404, body: { error: `There is no issue ${input.number}` } }
      return { status: 200, body: store.update(Number(input.number), asObject(input.fields)) }
    } else return { status: 404, body: { error: `Unknown: ${action}` } }
    return { status: 204 }
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', mock.origin)
    if (!url.pathname.startsWith(`${folder}/`)) return send(response, { status: 404, body: { error: 'Not in the folder of the server' } })
    const text = await readBody(request)
    const call: ApiCall = { method: request.method ?? 'GET', path: url.pathname.slice(folder.length), query: url.searchParams, body: text ? JSON.parse(text) : undefined }
    if (call.path.startsWith('/_mock/')) return send(response, control(call))

    const record: RecordedRequest = {
      method: call.method, path: call.path, query: Object.fromEntries(call.query), body: call.body,
      authorized: api.credential(request.headers) === MOCK_TOKEN, write: api.isWrite(call), status: null,
    }
    requests.push(record)
    const active = takeFault()
    // No reply at all. The connection stays open until the client gives up.
    if (active === 'timeout') return
    if (active === 'malformed') {
      record.status = 200
      response.writeHead(200, { 'content-type': 'application/json' })
      return response.end('<html><body>Sign in to the proxy</body></html>')
    }
    const reply = active ? faultReply(active, api) : record.authorized ? api.handle(call) : faultReply('wrong-token', api)
    record.status = reply.status
    send(response, reply)
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: Error) => send(response, api.error(400, error.message)))
  })
  await new Promise<void>((done, failed) => {
    server.once('error', failed)
    server.listen(port, '127.0.0.1', done)
  })
  mock.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}${folder}`
  api = APIS[id]({ store, origin: mock.origin, pageSize, enterprise, dataCenter })
  mock.endpoint = api.endpoint
  return mock
}

export { TRACKER_IDS, type TrackerId }
