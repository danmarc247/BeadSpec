// Contract tests: the replies have the form that each service documents and bd reads.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { MOCK_TOKEN, TRACKER_IDS, startMock, type TrackerId, type TrackerMock } from './mock.ts'

const mocks = {} as Record<TrackerId, TrackerMock>
beforeAll(async () => { for (const id of TRACKER_IDS) mocks[id] = await startMock(id, { pageSize: 4 }) })
afterEach(() => { for (const id of TRACKER_IDS) mocks[id].reset() })
afterAll(async () => { for (const id of TRACKER_IDS) await mocks[id].close() })

const AUTH: Record<TrackerId, (token: string) => Record<string, string>> = {
  linear: token => ({ authorization: token }),
  jira: token => ({ authorization: `Basic ${Buffer.from(`maya@harbor.example:${token}`).toString('base64')}` }),
  github: token => ({ authorization: `Bearer ${token}` }),
  gitlab: token => ({ 'private-token': token }),
}

async function call(id: TrackerId, method: string, path: string, body?: unknown, token = MOCK_TOKEN) {
  const response = await fetch(path.startsWith('http') ? path : mocks[id].origin + path, {
    method, headers: { ...AUTH[id](token), 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : undefined }
}
const graphql = async (query: string, variables = {}) => (await call('linear', 'POST', '/graphql', { query, variables })).body.data

/** A cheap request that every service supports. */
const PROBE: Record<TrackerId, [string, string, unknown?]> = {
  linear: ['POST', '/graphql', { query: 'query { teams { nodes { id } } }' }],
  jira: ['GET', '/rest/api/3/issue/HRB-101'],
  github: ['GET', '/repos/harbor-example/harbor'],
  gitlab: ['GET', '/api/v4/projects/4201'],
}

describe.each(TRACKER_IDS)('%s mock', id => {
  const probe = (token?: string) => {
    const [method, path, body] = PROBE[id]
    return call(id, method, path, body, token)
  }

  it('only listens on this computer', () => {
    expect(new URL(mocks[id].origin).hostname).toBe('127.0.0.1')
    expect(new URL(mocks[id].endpoint).origin).toBe(mocks[id].origin)
  })

  it('refuses a wrong token and never records it', async () => {
    expect((await probe()).status).toBe(200)
    expect((await probe('wrong-secret')).status).toBe(401)
    expect(mocks[id].requests.map(request => [request.authorized, request.status])).toEqual([[true, 200], [false, 401]])
    expect(JSON.stringify(mocks[id].requests)).not.toMatch(/wrong-secret|harbor-mock-token/)
  })

  it('simulates failures, for a number of requests or until the reset', async () => {
    mocks[id].fail('rate-limit', 1)
    const limited = await probe()
    expect(limited.status).toBe(429)
    expect(limited.headers.get('retry-after')).toBe('1')
    expect((await probe()).status).toBe(200)

    mocks[id].fail('server-error')
    expect([(await probe()).status, (await probe()).status]).toEqual([503, 503])
    mocks[id].fail('malformed')
    await expect(probe()).rejects.toThrow(SyntaxError)
    mocks[id].reset()
    expect((await probe()).status).toBe(200)
  })

  it('can leave a request without an answer', async () => {
    mocks[id].fail('timeout', 1)
    await expect(fetch(mocks[id].origin, { signal: AbortSignal.timeout(100) })).rejects.toThrow(/timeout/i)
    expect(mocks[id].requests[0].status).toBeNull()
  })

  it('goes back to the sample issues', async () => {
    const before = mocks[id].issues()
    mocks[id].edit(before[0].number, { title: 'Changed' })
    expect(mocks[id].issues()).not.toEqual(before)
    mocks[id].reset()
    expect(mocks[id].issues()).toEqual(before)
    expect(mocks[id].requests).toEqual([])
  })

  it('has the same functions over HTTP', async () => {
    const [{ number }] = mocks[id].issues()
    expect((await call(id, 'POST', '/_mock/edit', { number, fields: { title: 'Changed' } })).body.title).toBe('Changed')
    expect((await call(id, 'POST', '/_mock/fail', { fault: 'server-error', times: 1 })).status).toBe(204)
    expect((await probe()).status).toBe(503)
    expect((await call(id, 'GET', '/_mock/requests')).body).toHaveLength(1)
    expect((await call(id, 'POST', '/_mock/fail', { fault: 'fire' })).status).toBe(400)
    expect((await call(id, 'POST', '/_mock/reset')).status).toBe(204)
    expect((await call(id, 'GET', '/_mock/issues')).body).toEqual(mocks[id].issues())
  })
})

describe('Linear', () => {
  const ISSUES = 'query Issues($filter: IssueFilter!, $first: Int!, $after: String) { issues(first: $first, after: $after, filter: $filter) { nodes { id } } }'
  const team = { team: { id: { eq: '11111111-1111-4111-8111-111111111111' } } }

  it('pages through the issues with a cursor', async () => {
    const first = (await graphql(ISSUES, { filter: team, first: 100 })).issues
    expect(first.nodes).toHaveLength(4)
    expect(first.pageInfo.hasNextPage).toBe(true)
    const second = (await graphql(ISSUES, { filter: team, first: 100, after: first.pageInfo.endCursor })).issues
    expect(second.pageInfo).toEqual({ hasNextPage: false, endCursor: null })
    expect([...first.nodes, ...second.nodes].map(node => node.identifier)).toEqual(['HAR-38', 'HAR-41', 'HAR-42', 'HAR-43', 'HAR-44', 'HAR-45'])
  })

  it('creates and updates an issue with states and labels by id', async () => {
    const { team: { states, labels } } = await graphql('query TeamStates($teamId: String!) { team(id: $teamId) { id } }', { teamId: team.team.id.eq })
    const id = (nodes: Array<{ id: string; name: string }>, name: string) => nodes.find(node => node.name === name)!.id
    const { issueCreate } = await graphql('mutation CreateIssue($input: IssueCreateInput!) { issueCreate(input: $input) { success } }', {
      input: { title: 'New', description: 'Text', priority: 1, stateId: id(states.nodes, 'Todo'), labelIds: [id(labels.nodes, 'bug')] },
    })
    expect(issueCreate.issue).toMatchObject({ identifier: 'HAR-46', priority: 1, state: { name: 'Todo', type: 'unstarted' }, labels: { nodes: [{ name: 'bug' }] }, completedAt: null })
    const { issueUpdate } = await graphql('mutation UpdateIssue($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }', {
      id: issueCreate.issue.id, input: { stateId: id(states.nodes, 'Done') },
    })
    expect(issueUpdate.issue).toMatchObject({ title: 'New', state: { type: 'completed' }, completedAt: expect.any(String) })
    expect(mocks.linear.requests.map(request => request.write)).toEqual([false, true, true])
  })

  it('reports operations and filters it does not know', async () => {
    expect((await call('linear', 'POST', '/graphql', { query: 'query { cycles { nodes { id } } }' })).status).toBe(400)
    const reply = await call('linear', 'POST', '/graphql', { query: ISSUES, variables: { filter: { cycle: {} } } })
    expect(reply.body.errors[0].message).toContain('does not know the filter "cycle"')
  })
})

describe('Jira', () => {
  const search = (extra = '') => `/rest/api/3/search/jql?maxResults=100&jql=${encodeURIComponent('project = "HRB" ORDER BY updated DESC')}${extra}`

  it('pages with a token in version 3 and with an offset in version 2', async () => {
    const first = (await call('jira', 'GET', search())).body
    expect(first).toMatchObject({ isLast: false, nextPageToken: expect.any(String) })
    const second = (await call('jira', 'GET', search(`&nextPageToken=${first.nextPageToken}`))).body
    expect(second.isLast).toBe(true)
    expect([...first.issues, ...second.issues]).toHaveLength(6)
    const old = (await call('jira', 'GET', search().replace('/3/search/jql', '/2/search'))).body
    expect(old).toMatchObject({ startAt: 0, maxResults: 4, total: 6 })
  })

  it('stores descriptions as documents, with real lists', async () => {
    const body = { fields: { project: { key: 'HRB' }, summary: 'New', issuetype: { name: 'Bug' }, description: 'plain text' } }
    expect((await call('jira', 'POST', '/rest/api/3/issue', body)).status).toBe(400)
    mocks.jira.edit(101, { description: 'Intro\n- one\n- two' })
    const { fields } = (await call('jira', 'GET', '/rest/api/3/issue/HRB-101')).body
    expect(fields.description.content.map((block: { type: string }) => block.type)).toEqual(['paragraph', 'bulletList'])
    expect((await call('jira', 'GET', '/rest/api/2/issue/HRB-101')).body.fields.description).toBe('Intro\n- one\n- two')
  })

  it('starts every new issue in the first state and changes it with a transition', async () => {
    const created = await call('jira', 'POST', '/rest/api/3/issue', { fields: { project: { key: 'HRB' }, summary: 'New', issuetype: { name: 'Bug' }, labels: ['a'] } })
    expect(created).toMatchObject({ status: 201, body: { key: 'HRB-106' } })
    const path = '/rest/api/3/issue/HRB-106'
    expect((await call('jira', 'GET', path)).body.fields).toMatchObject({ status: { name: 'To Do' }, resolution: null })
    const { transitions } = (await call('jira', 'GET', `${path}/transitions`)).body
    const done = transitions.find((entry: { to: { name: string } }) => entry.to.name === 'Done')
    expect((await call('jira', 'POST', `${path}/transitions`, { transition: { id: done.id } })).status).toBe(204)
    expect((await call('jira', 'GET', path)).body.fields).toMatchObject({ status: { name: 'Done' }, resolution: { name: 'Done' } })
  })

  it('refuses labels with spaces and unknown conditions', async () => {
    expect((await call('jira', 'PUT', '/rest/api/3/issue/HRB-101', { fields: { labels: ['two words'] } })).status).toBe(400)
    const reply = await call('jira', 'GET', `/rest/api/3/search/jql?jql=${encodeURIComponent('sprint = 4')}`)
    expect(reply).toMatchObject({ status: 400, body: { errorMessages: [expect.stringContaining('sprint = 4')] } })
  })
})

describe('GitHub', () => {
  const REPO = '/repos/harbor-example/harbor'

  it('pages with a Link header and lists pull requests as issues', async () => {
    const found = []
    let next: string | undefined = `${REPO}/issues?state=all&per_page=100&page=1`
    while (next) {
      const { body, headers } = await call('github', 'GET', next)
      found.push(...body)
      next = /<([^>]+)>; rel="next"/.exec(headers.get('link') ?? '')?.[1]
    }
    expect(found.filter(entry => entry.pull_request).map(entry => entry.number)).toEqual([119, 128, 129, 130, 131, 132])
    expect(found.filter(entry => !entry.pull_request)).toHaveLength(6)
  })

  it('filters by state and time', async () => {
    mocks.github.edit(115, { updatedAt: '2040-01-01T00:00:00Z' })
    const { body } = await call('github', 'GET', `${REPO}/issues?state=open&since=2039-01-01T00:00:00Z`)
    expect(body).toMatchObject([{ number: 115, updated_at: '2040-01-01T00:00:00Z' }])
  })

  it('numbers new issues after the pull requests and closes them on request', async () => {
    const { body } = await call('github', 'POST', `${REPO}/issues`, { title: 'New', body: 'Text', labels: ['type::bug'] })
    expect(body).toMatchObject({ number: 133, state: 'open', labels: [{ name: 'type::bug' }] })
    expect((await call('github', 'PATCH', `${REPO}/issues/133`, { state: 'closed' })).body).toMatchObject({ title: 'New', closed_at: expect.any(String) })
  })

  it('stores sub-issues and blocking issues by their global id', async () => {
    const { body: { id } } = await call('github', 'GET', `${REPO}/issues/113`)
    expect((await call('github', 'POST', `${REPO}/issues/112/dependencies/blocked_by`, { issue_id: id })).status).toBe(201)
    expect((await call('github', 'GET', `${REPO}/issues/112/dependencies/blocked_by`)).body).toMatchObject([{ number: 113 }])
    expect((await call('github', 'GET', `${REPO}/issues/112/sub_issues`)).body).toEqual([])
  })

  it('does not find other repositories', async () => {
    expect((await call('github', 'GET', '/repos/harbor-example/other')).status).toBe(404)
  })
})

describe('GitLab', () => {
  const PROJECT = '/api/v4/projects/4201'

  it('pages with a header and accepts the project path', async () => {
    const path = '/api/v4/projects/harbor-example%2Fharbor/issues?per_page=100'
    const first = await call('gitlab', 'GET', path)
    expect(first.headers.get('x-next-page')).toBe('2')
    const second = await call('gitlab', 'GET', `${path}&page=2`)
    expect(second.headers.get('x-next-page')).toBe('')
    expect([...first.body, ...second.body].map(issue => issue.iid)).toEqual([21, 22, 23, 24, 25])
  })

  it('ignores the state when it creates an issue, and changes it with an event', async () => {
    const created = await call('gitlab', 'POST', `${PROJECT}/issues`, { title: 'New', labels: ['a'], state_event: 'close' })
    expect(created).toMatchObject({ status: 201, body: { iid: 26, state: 'opened' } })
    expect((await call('gitlab', 'PUT', `${PROJECT}/issues/26`, { state_event: 'close' })).body).toMatchObject({ state: 'closed', labels: ['a'] })
  })

  it('stores links and milestones', async () => {
    expect((await call('gitlab', 'POST', `${PROJECT}/issues/21/links`, { target_issue_iid: 23, link_type: 'is_blocked_by' })).status).toBe(201)
    expect((await call('gitlab', 'GET', `${PROJECT}/issues/21/links`)).body).toMatchObject([{ iid: 23, link_type: 'is_blocked_by' }])
    expect((await call('gitlab', 'GET', `${PROJECT}/issues/23/links`)).body).toMatchObject([{ iid: 21, link_type: 'blocks' }])
    const { body: { id, iid } } = await call('gitlab', 'POST', `${PROJECT}/milestones`, { title: 'Season opening' })
    expect((await call('gitlab', 'PUT', `${PROJECT}/milestones/${id}`, { state_event: 'close' })).body).toMatchObject({ title: 'Season opening', state: 'closed' })
    expect((await call('gitlab', 'GET', `${PROJECT}/milestones?iids[]=${iid}`)).body).toHaveLength(1)
  })
})

describe('a mock of an own server', () => {
  const get = async (url: string, headers: Record<string, string>) => {
    const response = await fetch(url, { headers })
    return { status: response.status, body: await response.json() }
  }

  it('lives in a folder and knows nothing outside it', async () => {
    const mock = await startMock('gitlab', { folder: '/gitlab', project: 'harbor-example/apps/harbor' })
    try {
      const path = `/api/v4/projects/${encodeURIComponent('harbor-example/apps/harbor')}/issues`
      const { status, body } = await get(mock.origin + path, AUTH.gitlab(MOCK_TOKEN))
      expect([status, body[0].web_url.startsWith(`${mock.origin}/harbor-example/apps/harbor/-/issues/`)]).toEqual([200, true])
      expect((await get(new URL(mock.origin).origin + path, AUTH.gitlab(MOCK_TOKEN))).status).toBe(404)
    } finally { await mock.close() }
  })

  it('has the pages of GitHub Enterprise Server outside /api/v3', async () => {
    const mock = await startMock('github', { folder: '/api/v3', enterprise: true })
    try {
      const { body } = await get(`${mock.origin}/repos/harbor-example/harbor/issues`, AUTH.github(MOCK_TOKEN))
      expect(body[0].html_url).toBe(`${new URL(mock.origin).origin}/harbor-example/harbor/issues/${body[0].number}`)
    } finally { await mock.close() }
  })

  it('takes only a personal access token as Jira Data Center, and has no version 3', async () => {
    const mock = await startMock('jira', { folder: '/jira', dataCenter: true })
    try {
      const token = { authorization: `Bearer ${MOCK_TOKEN}` }
      expect((await get(`${mock.origin}/rest/api/2/issue/HRB-101`, token)).status).toBe(200)
      expect((await get(`${mock.origin}/rest/api/3/issue/HRB-101`, token)).status).toBe(404)
      expect((await get(`${mock.origin}/rest/api/2/issue/HRB-101`, AUTH.jira(MOCK_TOKEN))).status).toBe(401)
    } finally { await mock.close() }
  })
})
