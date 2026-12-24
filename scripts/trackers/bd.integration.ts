// Runs the installed bd against the mock servers: `bun run test:trackers`.
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { SeedIssue } from '../../test-data/seed.ts'
import { guideVariant, type VariantId } from '../../src/lib/trackers/guide/index.ts'
import { createTestData, isolatedEnv, removeTestData, type TestData } from '../test-data/create.ts'
import { findProgram } from '../test-data/tools.ts'
import { bdSettings, connect, guardedEnv, linkBeads, runBd, runTracker, startNetworkGuard, type BdProject, type BdResult, type NetworkGuard } from './bd.ts'
import { MOCK_TOKEN, TRACKER_IDS, startMock, type MockOptions, type TrackerId, type TrackerMock } from './mock.ts'

// vitest.integration.config.ts explains a skipped run, and refuses one in CI.
const hasBd = findProgram('bd') !== null

type Bead = SeedIssue & { external_ref?: string; metadata?: Record<string, string> | null }

const ROUTE = { 'gc.routed_to': 'harbor/worker' }
/** Beads that have no issue in any tracker: one open, one closed. */
const [OPEN_BEAD, CLOSED_BEAD] = ['harbor-9k2.3', 'harbor-9k2.1']
const directions = (id: TrackerId) => (id === 'linear' || id === 'jira' ? { pull: '--pull', push: '--push' } : { pull: '--pull-only', push: '--push-only' })

let guard: NetworkGuard
beforeAll(async () => { guard = await startNetworkGuard() })
afterAll(() => guard.close())

/** A project that is connected to one mock server. Every test works on its own copy. */
class Harness {
  readonly id: TrackerId
  mock!: TrackerMock
  private template!: TestData
  private copies: string[] = []

  constructor(id: TrackerId) { this.id = id }

  async start(options: { enterprise?: boolean } = {}) {
    this.template = createTestData()
    // Small pages: every list of issues needs more than one request.
    this.mock = await startMock(this.id, { pageSize: 4, ...options })
    const target: BdProject = { ...this.template, guard }
    await connect(target, this.mock)
    await linkBeads(target, this.mock, ['--set-metadata', `gc.routed_to=${ROUTE['gc.routed_to']}`])
  }

  async stop() {
    await this.mock.close()
    removeTestData(this.template.folder)
  }

  clean() {
    this.mock.reset()
    for (const folder of this.copies.splice(0)) removeTestData(folder)
  }

  project() {
    const folder = mkdtempSync(join(realpathSync.native(tmpdir()), 'beadspec-trackers-'))
    this.copies.push(folder)
    cpSync(this.template.folder, folder, { recursive: true })
    const move = (path: string) => join(folder, relative(this.template.folder, path))
    return new Project(this.mock, { project: move(this.template.project), env: isolatedEnv(move(this.template.home)), guard })
  }
}

class Project {
  readonly mock: TrackerMock
  readonly target: BdProject

  constructor(mock: TrackerMock, target: BdProject) {
    this.mock = mock
    this.target = target
  }

  /** Runs a bd command that must work. */
  async bd(...args: string[]): Promise<string> {
    const { code, stdout, stderr } = await runBd(this.target, args)
    expect(code, stderr).toBe(0)
    return stdout
  }

  run(args: string[], options?: { token?: string; timeout?: number }): Promise<BdResult> {
    return runTracker(this.target, this.mock, args, options)
  }

  pull(options?: { token?: string; timeout?: number }) {
    return this.run(['sync', directions(this.mock.id).pull, '--json'], options)
  }

  push(beads: string[], options?: { token?: string }) {
    return this.run(['sync', directions(this.mock.id).push, '--issues', beads.join(','), '--json'], options)
  }

  async beads(): Promise<Bead[]> {
    return JSON.parse(await this.bd('list', '--all', '--json', '--limit', '0'))
  }

  async bead(id: string): Promise<Bead> {
    return JSON.parse(await this.bd('show', id, '--json'))[0]
  }

  writes() {
    return this.mock.requests.filter(request => request.write)
  }
}

/** The JSON at the end of the output. bd prints other lines before it, even with --json. */
function lastJson(stdout: string) {
  const start = stdout.startsWith('{') ? 0 : stdout.lastIndexOf('\n{') + 1
  return JSON.parse(stdout.slice(start))
}
/** Linear and Jira report `stats`, GitLab the same numbers without it. */
const statsOf = ({ stdout }: BdResult) => {
  const result = lastJson(stdout)
  return result.stats ?? result
}
/** bd rounds the time of a sync up to the next second. A local change must be later than that to count. */
const afterSync = () => delay(2_000)
/** Clearly later than anything bd does in a test. */
const soon = () => new Date(Date.now() + 60_000).toISOString()

describe.skipIf(!hasBd).each(TRACKER_IDS)('bd %s', id => {
  const harness = new Harness(id)
  beforeAll(() => harness.start())
  afterAll(() => harness.stop())
  afterEach(() => {
    harness.clean()
    // Nothing tried to leave this computer.
    expect(guard.attempts.splice(0)).toEqual([])
  })

  it('shows its status without contacting the service', async () => {
    const project = harness.project()
    const { code, stdout, stderr } = await project.run(['status', '--json'])
    expect(code, stderr).toBe(0)
    expect(stdout).toContain(id === 'linear' ? '"configured": true' : harness.mock.origin)
    expect(stdout + stderr).not.toContain(MOCK_TOKEN)
    expect(harness.mock.requests).toEqual([])
  })

  it('previews a sync without changing anything', async () => {
    const project = harness.project()
    const before = await project.beads()
    const upstream = harness.mock.issues()
    const result = await project.run(['sync', '--dry-run', '--json'])
    expect(result.code, result.stderr).toBe(0)
    if (id !== 'github') expect(statsOf(result)).toMatchObject({ errors: 0 })
    expect(harness.mock.requests.length).toBeGreaterThan(0)
    expect(project.writes()).toEqual([])
    expect(harness.mock.issues()).toEqual(upstream)
    expect(await project.beads()).toEqual(before)
  })

  it('reads every page: new, changed and closed issues', async () => {
    const project = harness.project()
    const before = await project.beads()
    const { code, stderr } = await project.pull()
    expect(code, stderr).toBe(0)
    expect(project.writes()).toEqual([])

    const after = await project.beads()
    const issues = harness.mock.issues()
    for (const issue of issues) {
      const bead = after.find(entry => entry.external_ref === harness.mock.urlOf(issue.number))
      expect(bead, issue.title).toMatchObject({ title: issue.title })
      expect(bead!.status === 'closed', issue.title).toBe(Boolean(issue.closedAt))
    }
    // Only the issue without a bead became a new one.
    expect(after).toHaveLength(before.length + 1)
    const known = new Set(before.map(bead => bead.id))
    const unlinked = issues.find(issue => issue.bead === null)!
    // Jira Cloud has paragraphs instead of empty lines.
    const description = id === 'jira' ? unlinked.description.replace(/\n\n/g, '\n') : unlinked.description
    expect(after.filter(bead => !known.has(bead.id)).map(bead => [bead.title, bead.description])).toEqual([[unlinked.title, description]])
  })

  it('sends chosen beads once', async () => {
    const project = harness.project()
    const count = harness.mock.issues().length
    const { code, stderr } = await project.push([OPEN_BEAD])
    expect(code, stderr).toBe(0)
    const { title, external_ref } = await project.bead(OPEN_BEAD)
    const created = harness.mock.issues()[count]
    expect(created).toMatchObject({ title, assignee: null })
    expect(external_ref).toContain(harness.mock.urlOf(created.number))

    await afterSync()
    await project.bd('update', OPEN_BEAD, '--title', 'Find free berths')
    expect((await project.push([OPEN_BEAD])).code).toBe(0)
    expect(harness.mock.issues()).toHaveLength(count + 1)
    expect(harness.mock.issues()[count].title).toBe('Find free berths')
  })

  it('previews a push without sending it', async () => {
    const project = harness.project()
    const { code } = await project.run(['sync', directions(id).push, '--issues', OPEN_BEAD, '--dry-run'])
    expect(code).toBe(0)
    expect(project.writes()).toEqual([])
    expect((await project.bead(OPEN_BEAD)).external_ref).toBeUndefined()
  })

  it.each(['local', id])('keeps the %s version when both sides changed', async winner => {
    const project = harness.project()
    expect((await project.pull()).code).toBe(0)
    await afterSync()
    const { bead, number } = harness.mock.issues().find(issue => issue.bead && !issue.closedAt)!
    await project.bd('update', bead!, '--title', 'Changed in Beads')
    harness.mock.edit(number, { title: 'Changed upstream', updatedAt: soon() })
    const { code, stderr } = await project.run(['sync', `--prefer-${winner}`, '--issues', bead!])
    expect(code, stderr).toBe(0)
    const expected = winner === 'local' ? 'Changed in Beads' : 'Changed upstream'
    expect((await project.bead(bead!)).title).toBe(expected)
    expect(harness.mock.issues().find(issue => issue.number === number)!.title).toBe(expected)
  })

  it('waits and tries again after a rate limit', async () => {
    const project = harness.project()
    harness.mock.fail('rate-limit', 1)
    const { code, stderr } = await project.pull()
    expect(code, stderr).toBe(0)
    expect(harness.mock.requests[0].status).toBe(429)
  })

  it.each([
    ['a wrong token', { token: 'wrong-secret' }, null],
    ['a malformed answer', {}, 'malformed'],
    // bd itself waits 30 seconds for each answer and then tries again.
    ['no answer', { timeout: 5_000 }, 'timeout'],
  ] as const)('reads nothing after %s', async (_, options, fault) => {
    const project = harness.project()
    const before = await project.beads()
    if (fault) harness.mock.fail(fault)
    const { code, stdout, stderr } = await project.pull(options)
    expect(code).toBe(fault === 'timeout' ? null : 1)
    expect(stdout + stderr).not.toContain('wrong-secret')
    expect(await project.beads()).toEqual(before)
    // The project still works afterwards.
    harness.mock.reset()
    expect((await project.pull()).code).toBe(0)
  })

  it('does not write a token to the project', async () => {
    const project = harness.project()
    await project.pull()
    const folder = join(project.target.project, '.beads')
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isFile()) expect(readFileSync(join(folder, entry.name), 'utf8'), entry.name).not.toContain(MOCK_TOKEN)
    }
  })

  // The tests below describe mistakes of bd 1.4.1 that BeadSpec+ has to guard against. When one
  // of them fails after an update of bd, check whether its guard is still needed.
  it('KNOWN DEFECT: a pull replaces the metadata, which holds the Gas City route', async () => {
    const project = harness.project()
    const linked = harness.mock.issues().flatMap(issue => issue.bead ?? [])
    expect((await project.bead(linked[0])).metadata).toEqual(ROUTE)
    expect((await project.pull()).code).toBe(0)
    for (const bead of linked) expect((await project.bead(bead)).metadata ?? {}, bead).not.toHaveProperty(['gc.routed_to'])
  })

  it('KNOWN DEFECT: a pull removes labels that the tracker does not have', async () => {
    const project = harness.project()
    const { bead } = harness.mock.issues().find(issue => issue.change || issue.bead === 'harbor-7qa')!
    const mine = (labels: string[] = []) => labels.filter(label => /^(openspec|branch|repo|worktree):/.test(label))
    expect(mine((await project.bead(bead!)).labels).length).toBeGreaterThanOrEqual(3)
    expect((await project.pull()).code).toBe(0)
    expect(mine((await project.bead(bead!)).labels)).toEqual([])
  })

  if (id === 'jira' || id === 'gitlab') {
    it('KNOWN DEFECT: a refused push ends with exit code 0, and the local change can get lost afterwards', async () => {
      const project = harness.project()
      expect((await project.pull()).code).toBe(0)
      const { bead, number, title } = harness.mock.issues().find(issue => issue.bead && !issue.closedAt)!
      await afterSync()
      await project.bd('update', bead!, '--title', 'Only here')
      const refused = await project.push([bead!], { token: 'wrong-secret' })
      // Only the number of errors tells that nothing was sent.
      expect(refused.code).toBe(0)
      expect(statsOf(refused)).toMatchObject({ errors: 1, pushed: 0 })
      if (id === 'jira') expect(lastJson(refused.stdout).success).toBe(true)
      expect(refused.stdout + refused.stderr).not.toContain('wrong-secret')

      // bd stores the failed push as a sync, so it no longer counts the bead as changed. After any
      // change upstream it takes the whole issue from there, although the local version is preferred.
      harness.mock.edit(number, { priority: 3, updatedAt: soon() })
      const next = await project.run(['sync', '--prefer-local', '--json'])
      expect(next.code).toBe(0)
      expect(statsOf(next)).toMatchObject({ conflicts: 0 })
      expect((await project.bead(bead!)).title).toBe(title)
    })
  } else {
    it('reports a push that was refused', async () => {
      const project = harness.project()
      const { code, stdout, stderr } = await project.push([OPEN_BEAD], { token: 'wrong-secret' })
      expect(code).toBe(1)
      expect(stdout + stderr).not.toContain('wrong-secret')
    })
  }

  if (id !== 'jira') {
    it('sends a closed bead as closed', async () => {
      const project = harness.project()
      expect((await project.push([CLOSED_BEAD])).code).toBe(0)
      expect(harness.mock.issues().slice(-1)[0].closedAt).toBeDefined()
    })
  }

  if (id === 'linear' || id === 'jira') {
    it('KNOWN DEFECT: the status never shows the last sync', async () => {
      const project = harness.project()
      expect(lastJson((await project.pull()).stdout).last_sync).not.toBe('')
      expect(lastJson((await project.run(['status', '--json'])).stdout).last_sync).toBe('')
    })

    it('KNOWN DEFECT: --create-only still changes linked beads', async () => {
      const project = harness.project()
      const { bead, title } = harness.mock.issues().find(issue => issue.bead && issue.title.includes(' also ') || issue.title.includes('and the agent'))!
      expect((await project.bead(bead!)).title).not.toBe(title)
      expect((await project.run(['sync', '--pull', '--create-only', '--json'])).code).toBe(0)
      expect((await project.bead(bead!)).title).toBe(title)
    })
  }

  if (id === 'linear') {
    it('KNOWN DEFECT: LINEAR_API_ENDPOINT alone does not redirect bd', async () => {
      const project = harness.project()
      await project.bd('config', 'unset', 'linear.api_endpoint')
      expect((await project.pull()).code).toBe(1)
      expect(harness.mock.requests).toEqual([])
      // The guard caught it. Without the guard this would have reached the real service.
      expect(new Set(guard.attempts.splice(0))).toEqual(new Set(['api.linear.app:443']))
    })

    it('KNOWN DEFECT: without a state map bd recommends a command that does not exist', async () => {
      const project = harness.project()
      for (const state of ['backlog', 'unstarted', 'started', 'completed']) await project.bd('config', 'unset', `linear.state_map.${state}`)
      const { code, stdout } = await project.push([OPEN_BEAD])
      expect(code).toBe(1)
      expect(lastJson(stdout).error).toContain("Run 'bd linear link'")
      expect(await project.bd('linear', '--help')).not.toMatch(/^ +link /m)
    })

    it('KNOWN DEFECT: acceptance criteria and notes end up in the description, again with every push', async () => {
      const project = harness.project()
      await project.bd('update', OPEN_BEAD, '--acceptance', 'Finds free berths', '--description', 'Search')
      const copies = (text = '') => text.split('## Acceptance Criteria').length - 1
      expect((await project.push([OPEN_BEAD])).code).toBe(0)
      const [{ number }] = harness.mock.issues().slice(-1)
      harness.mock.edit(number, { title: 'Changed upstream', updatedAt: soon() })
      expect((await project.pull()).code).toBe(0)
      expect(copies((await project.bead(OPEN_BEAD)).description)).toBe(1)
      await afterSync()
      await project.bd('update', OPEN_BEAD, '--title', 'Changed again')
      expect((await project.push([OPEN_BEAD])).code).toBe(0)
      expect(copies(harness.mock.issues().find(issue => issue.number === number)!.description)).toBe(2)
    })
  }

  if (id === 'jira') {
    it('KNOWN DEFECT: a closed bead is sent as "To Do", and the next sync opens the bead again', async () => {
      const project = harness.project()
      expect((await project.push([CLOSED_BEAD])).code).toBe(0)
      const [created] = harness.mock.issues().slice(-1)
      expect(created.state).toBe('To Do')
      expect((await project.bead(CLOSED_BEAD)).status).toBe('closed')
      await afterSync()
      expect((await project.run(['sync', '--json'])).code).toBe(0)
      expect((await project.bead(CLOSED_BEAD)).status).toBe('open')
    })

    it('KNOWN DEFECT: lists in a description are lost', async () => {
      const project = harness.project()
      const { bead, number } = harness.mock.issueOf('harbor-c0e')
      harness.mock.edit(number, { description: 'Before the upgrade\n- stop the importer\n- make a backup' })
      expect((await project.pull()).code).toBe(0)
      expect((await project.bead(bead!)).description).toBe('Before the upgrade')
    })

    it('KNOWN DEFECT: a pull removes the assignee', async () => {
      const project = harness.project()
      expect(harness.mock.issueOf('harbor-c0e').assignee).toBe('jonas')
      expect((await project.bead('harbor-c0e')).assignee).toBe('jonas')
      expect((await project.pull()).code).toBe(0)
      expect((await project.bead('harbor-c0e')).assignee).toBeUndefined()
    })

    it('works with Data Center: access token and API version 2', async () => {
      const project = harness.project()
      await project.bd('config', 'set', 'jira.api_version', '2')
      expect((await project.pull()).code).toBe(0)
      expect((await project.push([OPEN_BEAD])).code).toBe(0)
      expect(harness.mock.requests.every(request => request.path.startsWith('/rest/api/2/'))).toBe(true)
    })
  }

  if (id === 'github') {
    it('KNOWN DEFECT: a sync prints no JSON, even with --json', async () => {
      const { code, stdout } = await harness.project().pull()
      expect(code).toBe(0)
      expect(stdout).toMatch(/^✓ Pulled 6 issues/)
    })

    it('leaves out pull requests', async () => {
      const project = harness.project()
      expect((await project.pull()).code).toBe(0)
      // One bead of the sample project names a ticket of another system.
      const refs = (await project.beads()).flatMap(bead => bead.external_ref ?? []).filter(ref => ref.startsWith(harness.mock.origin))
      expect(refs).toHaveLength(6)
      expect(refs.filter(ref => ref.includes('/pull/'))).toEqual([])
    })
  }
})

describe.skipIf(!hasBd)('bd github with GitHub Enterprise', () => {
  const harness = new Harness('github')
  beforeAll(() => harness.start({ enterprise: true }))
  afterAll(() => harness.stop())
  afterEach(() => {
    harness.clean()
    expect(guard.attempts.splice(0)).toEqual([])
  })

  it('KNOWN DEFECT: every push creates the issue again when the address does not contain github.com', async () => {
    const project = harness.project()
    const count = harness.mock.issues().length
    for (const pushes of [1, 2]) {
      expect((await project.push([OPEN_BEAD])).code).toBe(0)
      expect(harness.mock.issues()).toHaveLength(count + pushes)
    }
  })
})

// The guide in the app and on the website gives people these commands.
describe.skipIf(!hasBd)('the commands of the guide', () => {
  const account = 'maya@harbor.example'
  const cases: { name: string; id: TrackerId; variant: VariantId; project: string; options: MockOptions; canPush: boolean }[] = [
    { name: 'Linear', id: 'linear', variant: 'cloud', project: 'HAR', options: {}, canPush: true },
    { name: 'Jira Cloud', id: 'jira', variant: 'cloud', project: 'HRB', options: {}, canPush: true },
    { name: 'Jira Data Center in a folder', id: 'jira', variant: 'server', project: 'HRB', options: { dataCenter: true, folder: '/jira' }, canPush: true },
    { name: 'GitHub Enterprise Server', id: 'github', variant: 'server', project: 'harbor-example/harbor', options: { enterprise: true, folder: '/api/v3' }, canPush: false },
    { name: 'GitLab in a folder, with a subgroup', id: 'gitlab', variant: 'server', project: 'harbor-example/apps/harbor', options: { folder: '/gitlab', project: 'harbor-example/apps/harbor' }, canPush: true },
  ]

  it.each(cases)('work with $name', async ({ id, variant, project, options, canPush }) => {
    const data = createTestData()
    const mock = await startMock(id, options)
    try {
      const target: BdProject = { ...data, guard }
      const { commands, variables } = guideVariant(id, variant).copy({ address: mock.endpoint.replace(/\/api\/v3$/, ''), project, account })
      const extra = Object.fromEntries(variables.map(({ name, value }) => [name, value ?? MOCK_TOKEN]))
      const bd = async (command: string) => {
        const args = command.split(' ').slice(1).map(part => part.replace(/^"(.*)"$/, '$1').replace('<bead>', OPEN_BEAD))
        const result = await runBd(target, args, { extra })
        expect(result.code, `${command}: ${result.stderr}`).toBe(0)
        return result
      }
      if (id === 'linear') {
        // Only for the mock server. bd contacts Linear itself without it.
        await bd(`bd config set linear.api_endpoint ${mock.endpoint}`)
        extra.LINEAR_API_ENDPOINT = mock.endpoint
      }
      const before = JSON.parse((await bd('bd list --all --json --limit 0')).stdout).length
      const count = mock.issues().length
      for (const { command, changes } of commands) {
        const isPush = command.includes('--push')
        if (isPush && !canPush) continue
        const team = bdSettings('linear', mock.endpoint).config['linear.team_id']
        const sent = mock.requests.length
        await bd(command.replace('00000000-0000-0000-0000-000000000000', team))
        // The preview of a push reads only Beads.
        if (command.includes(' sync ') && !(isPush && !changes)) expect(mock.requests.length, command).toBeGreaterThan(sent)
        expect(mock.issues().length, command).toBe(count + (isPush && changes ? 1 : 0))
      }
      const after = JSON.parse((await bd('bd list --all --json --limit 0')).stdout).length
      expect(after).toBe(before + count)
      expect(mock.requests.filter(request => (request.status ?? 0) >= 400)).toEqual([])
      expect(guard.attempts.splice(0)).toEqual([])
    } finally {
      await mock.close()
      removeTestData(data.folder)
    }
  })
})

describe('the network guard', () => {
  it('replaces proxies and removes the credentials and settings of the user', () => {
    const env = guardedEnv({
      PATH: '/bin', LINEAR_API_KEY: 'mine', jira_url: 'https://mine.example', GITHUB_TOKEN: 'mine', GH_TOKEN: 'mine', GITLAB_TOKEN: 'mine',
      AZURE_DEVOPS_PAT: 'mine', https_proxy: 'http://mine.example', NO_PROXY: '*',
    }, { origin: 'http://127.0.0.1:9' })
    expect(env).toEqual({ PATH: '/bin', HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9' })
  })

  it('refuses a mock server that is not on this computer', async () => {
    const target = { project: tmpdir(), env: {}, guard: { origin: '', attempts: [], close: async () => {} } }
    await expect(connect(target, { id: 'jira', endpoint: 'https://harbor.jira.example' })).rejects.toThrow('not on this computer')
  })
})
