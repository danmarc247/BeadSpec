import { asObject, asText, asTexts, bearer, given, type ApiContext, type Reply, type TrackerApi } from './api.ts'
import type { MockIssue } from './store.ts'

const seconds = (iso: string) => iso.replace(/\.\d+Z$/, 'Z')

/** GitHub's REST API: the repository, issues, sub-issues and blocking issues. */
export function githubApi({ store, origin, pageSize, enterprise }: ApiContext): TrackerApi {
  const { project } = store.tracker
  // bd only recognises addresses on the host of the API that also contain "github.com".
  const web = `${new URL(origin).origin}${enterprise ? '' : '/github.com'}/${project.key}`
  const [owner, name] = project.key.split('/')
  const repository = {
    id: Number(project.id), name, full_name: project.key, private: false, html_url: web, default_branch: 'main',
    description: 'Berth planning for small harbours', owner: { id: 1, login: owner, type: 'Organization' },
  }
  const user = (login: string) => ({ id: 100 + Object.keys(store.people).indexOf(login), login, type: 'User' })
  const label = (text: string) => ({ id: 500 + store.tracker.labels.indexOf(text), name: text, color: 'ededed' })
  const error = (status: number, message: string): Reply => ({ status, body: { message, status: String(status) } })

  const webUrl = (issue: MockIssue) => `${web}/issues/${issue.number}`
  const node = (issue: MockIssue) => ({
    id: issue.id,
    number: issue.number,
    title: issue.title,
    body: issue.description || null,
    state: issue.state,
    labels: issue.labels.map(label),
    assignee: issue.assignee ? user(issue.assignee) : null,
    assignees: issue.assignee ? [user(issue.assignee)] : [],
    user: user('maya'),
    comments: issue.comments?.length ?? 0,
    html_url: webUrl(issue),
    locked: false,
    created_at: seconds(issue.createdAt),
    updated_at: seconds(issue.updatedAt),
    closed_at: issue.closedAt ? seconds(issue.closedAt) : null,
  })

  // GitHub lists pull requests as issues too. Clients have to leave them out.
  const [oldest] = store.all()
  const pullNode = (pull: (typeof store.pullRequests)[number]) => ({
    ...node(oldest), id: 80_000 + pull.number, number: pull.number, title: pull.title, state: pull.state === 'open' ? 'open' : 'closed',
    html_url: `${web}/pull/${pull.number}`, pull_request: { url: `${origin}/repos/${project.key}/pulls/${pull.number}` },
  })

  function page(all: unknown[], path: string, query: URLSearchParams): Reply {
    const size = Math.min(Number(query.get('per_page') ?? 30), pageSize)
    const number = Number(query.get('page') ?? 1)
    const next = new URLSearchParams(query)
    next.set('page', String(number + 1))
    const hasNext = number * size < all.length
    return {
      status: 200,
      body: all.slice((number - 1) * size, number * size),
      ...(hasNext && { headers: { link: `<${origin}${path}?${next}>; rel="next"` } }),
    }
  }

  function list(query: URLSearchParams) {
    const state = query.get('state') ?? 'open'
    const since = Date.parse(query.get('since') ?? '1970-01-01')
    return [...store.all().map(node), ...store.pullRequests.map(pullNode)]
      .filter(entry => (state === 'all' || entry.state === state) && Date.parse(entry.updated_at) >= since)
      .sort((a, b) => a.number - b.number)
  }

  const fieldsOf = (body: Record<string, unknown>) =>
    given({ title: asText(body.title), description: asText(body.body), labels: asTexts(body.labels) })

  return {
    endpoint: origin,
    webUrl,
    credential: bearer,
    error,
    isWrite: ({ method }) => method !== 'GET',
    handle({ method, path, query, body: json }) {
      const body = asObject(json)
      const unknown = () => error(404, 'Not Found')
      if (method === 'GET' && path === '/user') return { status: 200, body: user('maya') }
      if (method === 'GET' && path === '/user/repos') return page([repository], path, query)

      const repositoryPath = `/repos/${project.key}`
      if (path !== repositoryPath && !path.startsWith(`${repositoryPath}/`)) return unknown()
      const rest = path.slice(repositoryPath.length)
      if (method === 'GET' && rest === '') return { status: 200, body: repository }
      if (method === 'GET' && rest === '/issues') return page(list(query), path, query)
      if (method === 'POST' && rest === '/issues') {
        if (!asText(body.title)) return error(422, 'Validation Failed')
        return { status: 201, body: node(store.create(fieldsOf(body))) }
      }

      const [, number, action] = /^\/issues\/(\d+)(\/sub_issues|\/dependencies\/blocked_by)?$/.exec(rest) ?? []
      const issue = number ? store.get(Number(number)) : undefined
      if (!issue) return unknown()
      if (action) {
        const field = action === '/sub_issues' ? 'children' : 'blockedBy'
        if (method === 'GET') return page(issue[field].map(entry => node(store.get(entry)!)), path, query)
        const other = store.byId(Number(field === 'children' ? body.sub_issue_id : body.issue_id))
        if (method !== 'POST' || !other) return unknown()
        if (!issue[field].includes(other.number)) store.update(issue.number, { [field]: [...issue[field], other.number] })
        return { status: 201, body: node(issue) }
      }
      if (method === 'GET') return { status: 200, body: node(issue) }
      if (method === 'PATCH') {
        const state = asText(body.state)
        if (state !== undefined && state !== 'open' && state !== 'closed') return error(422, 'Validation Failed')
        return { status: 200, body: node(store.update(issue.number, { ...fieldsOf(body), ...(state && { state }) })) }
      }
      return unknown()
    },
  }
}
