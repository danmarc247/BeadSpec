import type { IncomingHttpHeaders } from 'node:http'
import { asObject, asText, asTexts, given, type ApiContext, type Reply, type TrackerApi } from './api.ts'
import type { MockIssue, MockMilestone } from './store.ts'

/** GitLab's REST API: projects, issues, links between issues, and milestones (bd uses them for epics). */
export function gitlabApi({ store, origin, pageSize }: ApiContext): TrackerApi {
  const { project } = store.tracker
  const projectId = Number(project.id)
  const web = `${origin}/${project.key}`
  const [group, name] = project.key.split('/')
  const projectNode = { id: projectId, name: project.name, path: name, path_with_namespace: project.key, web_url: web, default_branch: 'main' }
  const error = (status: number, message: string): Reply => ({ status, body: { message: `${status} ${message}` } })
  const ok = (body: unknown, status = 200): Reply => ({ status, body })

  function user(login: string) {
    return { id: 100 + Object.keys(store.people).indexOf(login), username: login, name: store.people[login].name, state: 'active' }
  }
  const milestoneNode = (milestone: MockMilestone) => ({
    id: milestone.id, iid: milestone.iid, project_id: projectId, title: milestone.title, description: milestone.description,
    state: milestone.closed ? 'closed' : 'active', web_url: `${web}/-/milestones/${milestone.iid}`, updated_at: milestone.updatedAt,
  })
  const webUrl = (issue: MockIssue) => `${web}/-/issues/${issue.number}`
  function node(issue: MockIssue) {
    const milestone = store.allMilestones().find(entry => entry.id === issue.milestone)
    return {
      id: issue.id,
      iid: issue.number,
      project_id: projectId,
      title: issue.title,
      description: issue.description,
      state: issue.state,
      labels: issue.labels,
      assignee: issue.assignee ? user(issue.assignee) : null,
      assignees: issue.assignee ? [user(issue.assignee)] : [],
      author: user('maya'),
      milestone: milestone ? milestoneNode(milestone) : null,
      type: 'ISSUE',
      confidential: false,
      web_url: webUrl(issue),
      created_at: issue.createdAt,
      updated_at: issue.updatedAt,
      closed_at: issue.closedAt ?? null,
    }
  }

  function list(query: URLSearchParams): Reply {
    const state = query.get('state') ?? 'all'
    const after = Date.parse(query.get('updated_after') ?? '1970-01-01')
    const labels = query.get('labels')?.split(',') ?? []
    const assignee = query.get('assignee_username')
    const found = store.all().filter(issue =>
      (state === 'all' || issue.state === state) && Date.parse(issue.updatedAt) >= after
      && labels.every(label => issue.labels.includes(label)) && (!assignee || issue.assignee === assignee))
    const size = Math.min(Number(query.get('per_page') ?? 20), pageSize)
    const page = Number(query.get('page') ?? 1)
    return {
      ...ok(found.slice((page - 1) * size, page * size).map(node)),
      headers: { 'x-page': String(page), 'x-next-page': page * size < found.length ? String(page + 1) : '', 'x-total': String(found.length) },
    }
  }

  function stateOf(event: unknown): 'opened' | 'closed' | undefined {
    return event === 'close' ? 'closed' : event === 'reopen' ? 'opened' : undefined
  }
  const fieldsOf = (body: Record<string, unknown>) => given({
    title: asText(body.title),
    description: asText(body.description),
    labels: asTexts(body.labels) ?? asText(body.labels)?.split(','),
    milestone: typeof body.milestone_id === 'number' ? body.milestone_id : undefined,
  })

  const linksOf = (issue: MockIssue) => [
    ...issue.blockedBy.map(number => ({ ...node(store.get(number)!), link_type: 'is_blocked_by' })),
    ...store.all().filter(other => other.blockedBy.includes(issue.number)).map(other => ({ ...node(other), link_type: 'blocks' })),
  ]

  function link(issue: MockIssue, body: Record<string, unknown>): Reply {
    const target = store.get(Number(body.target_issue_iid))
    if (!target) return error(404, 'Not found')
    const type = asText(body.link_type) ?? 'relates_to'
    const [blocked, blocker] = type === 'blocks' ? [target, issue] : [issue, target]
    if (type !== 'relates_to') {
      if (blocked.blockedBy.includes(blocker.number)) return error(409, 'Issue(s) already assigned')
      store.update(blocked.number, { blockedBy: [...blocked.blockedBy, blocker.number] })
    }
    return ok({ source_issue: node(issue), target_issue: node(target), link_type: type }, 201)
  }

  function milestones(method: string, id: number | null, query: URLSearchParams, body: Record<string, unknown>): Reply {
    if (method === 'GET') {
      const iid = query.get('iids[]')
      return ok(store.allMilestones().filter(entry => !iid || entry.iid === Number(iid)).map(milestoneNode))
    }
    const event = body.state_event
    const saved = store.saveMilestone(id, given({
      title: asText(body.title), description: asText(body.description), closed: event === undefined ? undefined : event === 'close',
    }))
    return saved ? ok(milestoneNode(saved), id === null ? 201 : 200) : error(404, 'Not found')
  }

  return {
    endpoint: origin,
    webUrl,
    credential: (headers: IncomingHttpHeaders) => asText(headers['private-token']) ?? null,
    error,
    isWrite: ({ method }) => method !== 'GET',
    handle({ method, path, query, body: json }) {
      const body = asObject(json)
      if (method === 'GET' && path === '/api/v4/projects') return ok([projectNode])
      if (method === 'GET' && path === `/api/v4/groups/${encodeURIComponent(group)}/issues`) return list(query)
      const [, id, rest = ''] = /^\/api\/v4\/projects\/([^/]+)(\/.*)?$/.exec(path) ?? []
      if (!id || ![project.id, project.key].includes(decodeURIComponent(id))) return error(404, 'Project Not Found')
      if (method === 'GET' && rest === '') return ok(projectNode)
      if (rest === '/issues' && method === 'GET') return list(query)
      if (rest === '/issues' && method === 'POST') {
        // GitLab ignores state_event here: a new issue is always open.
        return asText(body.title) ? ok(node(store.create(fieldsOf(body))), 201) : error(400, 'title is missing')
      }
      const [, milestone] = /^\/milestones(?:\/(\d+))?$/.exec(rest) ?? []
      if (rest.startsWith('/milestones') && (method === 'GET' || (method === 'POST') !== Boolean(milestone))) {
        return milestones(method, milestone ? Number(milestone) : null, query, body)
      }

      const [, iid, links] = /^\/issues\/(\d+)(\/links)?$/.exec(rest) ?? []
      const issue = iid ? store.get(Number(iid)) : undefined
      if (!issue) return error(404, 'Not found')
      if (links && method === 'GET') return ok(linksOf(issue))
      if (links && method === 'POST') return link(issue, body)
      if (method === 'GET') return ok(node(issue))
      if (method === 'PUT') {
        const state = stateOf(body.state_event)
        return ok(node(store.update(issue.number, { ...fieldsOf(body), ...(state && { state }) })))
      }
      return error(405, 'Method Not Allowed')
    },
  }
}
