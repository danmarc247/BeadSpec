import { asObject, asText, asTexts, given, type ApiContext, type Reply, type TrackerApi } from './api.ts'
import type { MockIssue } from './store.ts'

const uuid = (kind: number, id: number) => `0000000${kind}-0000-4000-8000-${String(id).padStart(12, '0')}`
const STATE_TYPES: Record<string, string> = {
  Backlog: 'backlog', Todo: 'unstarted', 'In Progress': 'started', Done: 'completed', Canceled: 'canceled',
}

/** Linear's GraphQL API: teams, states, labels, issues and their changes. */
export function linearApi({ store, origin, pageSize }: ApiContext): TrackerApi {
  const { project, states, labels } = store.tracker
  const stateNodes = states.map(({ name }, i) => ({ id: uuid(2, i + 1), name, type: STATE_TYPES[name] }))
  const labelNodes = labels.map((name, i) => ({ id: uuid(3, i + 1), name }))
  const identifier = (issue: MockIssue) => `${project.key}-${issue.number}`
  const find = (id: unknown) => store.all().find(issue => uuid(1, issue.id) === id || identifier(issue) === id)
  const error = (status: number, message: string): Reply => ({
    status, body: { errors: [{ message, extensions: { code: status === 401 ? 'AUTHENTICATION_ERROR' : 'INVALID_INPUT' } }] },
  })
  const data = (body: unknown): Reply => ({ status: 200, body: { data: body } })

  // bd only recognises addresses that contain "linear.app/" and "/issue/".
  const webUrl = (issue: MockIssue) => `${origin}/linear.app/harbor/issue/${identifier(issue)}`

  function node(issue: MockIssue) {
    const person = issue.assignee ? store.people[issue.assignee] : null
    const parent = store.all().find(other => other.children.includes(issue.number))
    return {
      id: uuid(1, issue.id),
      identifier: identifier(issue),
      title: issue.title,
      description: issue.description,
      url: `${webUrl(issue)}/${issue.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      // Linear counts from 1 (urgent) to 4 (low). 0 is "no priority".
      priority: issue.priority === 4 ? 0 : issue.priority + 1,
      state: stateNodes.find(state => state.name === issue.state),
      assignee: person ? { id: uuid(4, Object.keys(store.people).indexOf(issue.assignee!) + 1), name: person.name, email: person.email, displayName: issue.assignee } : null,
      labels: { nodes: labelNodes.filter(label => issue.labels.includes(label.name)) },
      parent: parent ? { id: uuid(1, parent.id), identifier: identifier(parent) } : null,
      projectMilestone: null,
      relations: { nodes: [] },
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      completedAt: issue.closedAt ?? null,
    }
  }

  function fieldsOf(input: Record<string, unknown>) {
    const priority = typeof input.priority === 'number' ? (input.priority === 0 ? 4 : input.priority - 1) : undefined
    const labelIds = asTexts(input.labelIds)
    return given({
      title: asText(input.title),
      description: asText(input.description),
      priority,
      state: stateNodes.find(state => state.id === input.stateId)?.name,
      labels: labelIds && labelNodes.filter(label => labelIds.includes(label.id)).map(label => label.name),
    })
  }

  function create(input: Record<string, unknown>) {
    return node(store.create({ priority: 4, ...fieldsOf(input) }))
  }

  function update(id: unknown, input: Record<string, unknown>) {
    const issue = find(id)
    return issue && node(store.update(issue.number, fieldsOf(input)))
  }

  /** Only the filters that bd sends. A new one must be added here instead of being ignored. */
  function matches(issue: MockIssue, filter: Record<string, unknown>): boolean {
    return Object.entries(filter).every(([field, value]) => {
      const condition = asObject(value)
      switch (field) {
        case 'team': return asObject(condition.id).eq === project.id
        case 'number': return condition.eq === issue.number
        case 'description': return issue.description.includes(String(condition.contains))
        case 'updatedAt': return Date.parse(issue.updatedAt) >= Date.parse(String(condition.gte ?? condition.gt))
        case 'state': return (asTexts(asObject(condition.type).in) ?? []).includes(STATE_TYPES[issue.state])
        default: throw new Error(`The Linear mock does not know the filter "${field}"`)
      }
    })
  }

  function issues(variables: Record<string, unknown>) {
    const found = store.all().filter(issue => matches(issue, asObject(variables.filter)))
    const start = Number(variables.after ?? 0)
    const end = start + Math.min(Number(variables.first ?? 50), pageSize)
    const hasNextPage = end < found.length
    return { nodes: found.slice(start, end).map(node), pageInfo: { hasNextPage, endCursor: hasNextPage ? String(end) : null } }
  }

  return {
    endpoint: `${origin}/graphql`,
    webUrl,
    // Personal API keys are sent without "Bearer".
    credential: headers => (headers.authorization && !headers.authorization.includes(' ') ? headers.authorization : null),
    error,
    isWrite: ({ body }) => /^\s*mutation\b/.test(asText(asObject(body).query) ?? ''),
    handle({ method, path, body }) {
      if (method !== 'POST' || path !== '/graphql') return error(404, `The Linear mock has no ${method} ${path}`)
      const request = asObject(body)
      const query = asText(request.query) ?? ''
      const variables = asObject(request.variables)
      const input = asObject(variables.input)
      // The first field names the operation: `query Issues(...) { issues(...`.
      const operation = /\{\s*(\w+)/.exec(query.replace(/\([^)]*\)/g, ''))?.[1]
      const teamExists = variables.teamId === project.id
      switch (operation) {
        case 'teams': return data({ teams: { nodes: [{ id: project.id, name: project.name, key: project.key }] } })
        case 'team':
          if (!teamExists) return error(200, 'Entity not found: Team')
          return data({ team: { id: project.id, states: { nodes: stateNodes }, labels: { nodes: labelNodes, pageInfo: { hasNextPage: false, endCursor: null } } } })
        case 'issues': return data({ issues: issues(variables) })
        case 'issueCreate': return data({ issueCreate: { success: true, issue: create(input) } })
        case 'issueBatchCreate': {
          const list = Array.isArray(input.issues) ? input.issues : []
          return data({ issueBatchCreate: { success: true, issues: list.map(entry => create(asObject(entry))) } })
        }
        case 'issueUpdate': {
          const issue = update(variables.id, input)
          return issue ? data({ issueUpdate: { success: true, issue } }) : error(200, 'Entity not found: Issue')
        }
        case 'issueBatchUpdate':
          return data({ issueBatchUpdate: { success: true, issues: (asTexts(variables.ids) ?? []).map(id => update(id, input)) } })
        default: return error(400, `The Linear mock does not know the operation "${operation}"`)
      }
    },
  }
}
