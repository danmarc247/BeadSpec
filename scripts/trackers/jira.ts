import { asObject, asText, asTexts, bearer, given, type ApiContext, type Reply, type TrackerApi } from './api.ts'
import type { MockIssue } from './store.ts'

const PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest']
const TYPES: Record<string, string> = { Bug: 'bug', Story: 'feature', Epic: 'epic', Task: 'task', 'Sub-task': 'task' }
/** Jira sorts the states of every workflow into these three. */
const CATEGORIES: Record<string, string> = { open: 'new', closed: 'done' }
const typeName = (type: string) => Object.keys(TYPES).find(name => TYPES[name] === type) ?? 'Task'

const text = (value: string) => ({ type: 'paragraph', content: value ? [{ type: 'text', text: value }] : [] })
const LIST_ITEM = /^(?:([-*])|\d+\.) (.+)$/

/** Plain text in the document format of Jira Cloud, with real lists. */
export function toDocument(description: string) {
  const content: Array<{ type: string; content: unknown[] }> = []
  let listType: string | null = null
  for (const line of description.split('\n')) {
    const item = LIST_ITEM.exec(line)
    const type = item ? (item[1] ? 'bulletList' : 'orderedList') : null
    if (type && type !== listType) content.push({ type, content: [] })
    if (item) content[content.length - 1].content.push({ type: 'listItem', content: [text(item[2])] })
    else if (line) content.push(text(line))
    listType = type
  }
  return { type: 'doc', version: 1, content }
}

/** Every text in a document, one block per line. */
function toText(value: unknown): string {
  const node = asObject(value)
  if (typeof node.text === 'string') return node.text
  const children = Array.isArray(node.content) ? node.content : []
  return children.map(toText).join(node.type === 'paragraph' ? '' : '\n')
}

/** Jira's REST API, version 3 (Cloud) and 2 (Data Center): search, issues and transitions. */
export function jiraApi({ store, origin, pageSize, dataCenter }: ApiContext): TrackerApi {
  const { project, states } = store.tracker
  const key = (issue: MockIssue) => `${project.key}-${issue.number}`
  const time = (iso: string) => new Date(iso).toISOString().replace('Z', '+0000')
  const error = (status: number, message: string): Reply => ({ status, body: { errorMessages: [message], errors: {} } })
  const transitions = states.map(({ name, status }, i) => ({
    id: String(10 * (i + 1) + 1), name, to: { id: String(i + 1), name, statusCategory: { key: CATEGORIES[status] ?? 'indeterminate' } },
  }))

  function node(issue: MockIssue, version: string) {
    const person = issue.assignee ? store.people[issue.assignee] : null
    const description = version === '2' ? issue.description : issue.document ?? toDocument(issue.description)
    return {
      id: String(issue.id),
      key: key(issue),
      self: `${origin}/rest/api/${version}/issue/${issue.id}`,
      fields: {
        summary: issue.title,
        description: issue.description ? description : null,
        status: transitions.find(({ name }) => name === issue.state)!.to,
        priority: { id: String(issue.priority + 1), name: PRIORITIES[issue.priority] },
        issuetype: { id: String(10_001 + Object.keys(TYPES).indexOf(typeName(issue.type))), name: typeName(issue.type) },
        project: { id: project.id, key: project.key },
        assignee: person ? { accountId: `account-${issue.assignee}`, displayName: person.name, emailAddress: person.email } : null,
        labels: issue.labels,
        created: time(issue.createdAt),
        updated: time(issue.updatedAt),
        resolution: store.isClosed(issue) ? { id: '10000', name: 'Done' } : null,
      },
    }
  }

  /** The fields of a create or update request, or the reason why Jira would refuse them. */
  function fieldsOf(body: unknown, version: string) {
    const fields = asObject(asObject(body).fields)
    const type = asText(asObject(fields.issuetype).name)
    const priority = asText(asObject(fields.priority).name)
    const labels = asTexts(fields.labels)
    const { description } = fields
    if (type !== undefined && !(type in TYPES)) return 'Specify a valid issue type'
    if (priority !== undefined && !PRIORITIES.includes(priority)) return 'The priority selected is invalid.'
    const invalid = labels?.find(label => /\s/.test(label))
    if (invalid !== undefined) return `The label '${invalid}' contains spaces which is invalid.`
    if (description !== undefined && description !== null && (typeof description === 'string') !== (version === '2')) {
      return version === '2' ? 'Operation value must be a string' : 'Operation value must be an Atlassian Document (see the Atlassian Document Format)'
    }
    return given({
      title: asText(fields.summary),
      type: type && TYPES[type],
      priority: priority === undefined ? undefined : PRIORITIES.indexOf(priority),
      labels,
      ...(description !== undefined && (typeof description === 'string' ? { description } : { description: toText(description), document: description })),
    })
  }

  /** The conditions that bd puts in a search. Anything else is an error, as in a real search. */
  function search(jql: string): MockIssue[] {
    const conditions = jql.replace(/ ORDER BY updated DESC$/, '').split(' AND ')
    return store.all().filter(issue => conditions.every(condition => {
      const projects = /^project (?:= |IN )\(?((?:"[^"]+"(?:, )?)+)\)?$/.exec(condition)
      if (projects) return projects[1].split(', ').includes(`"${project.key}"`)
      const updated = /^updated >= "(\d{4}-\d\d-\d\d) (\d\d:\d\d)(?: UTC)?"$/.exec(condition)
      if (updated) return Date.parse(issue.updatedAt) >= Date.parse(`${updated[1]}T${updated[2]}:00Z`)
      const category = /^statusCategory (!?=) Done$/.exec(condition)
      if (category) return store.isClosed(issue) === (category[1] === '=')
      throw new Error(`The Jira mock does not know the condition: ${condition}`)
    })).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  }

  return {
    endpoint: origin,
    webUrl: issue => `${origin}/browse/${key(issue)}`,
    // Cloud: email and API token. Data Center: a personal access token.
    credential(headers) {
      const basic = /^Basic (.+)$/.exec(headers.authorization ?? '')?.[1]
      return basic && !dataCenter ? /:(.+)$/.exec(Buffer.from(basic, 'base64').toString())?.[1] ?? null : bearer(headers)
    },
    error,
    isWrite: ({ method }) => method !== 'GET',
    handle({ method, path, query, body }) {
      const [, version, rest] = /^\/rest\/api\/([23])(\/.*)$/.exec(path) ?? []
      const unknown = () => error(404, `The Jira mock has no ${method} ${path}`)
      if (!version || (dataCenter && version !== '2')) return unknown()

      if (method === 'GET' && rest === (version === '2' ? '/search' : '/search/jql')) {
        const found = search(query.get('jql') ?? '')
        const start = Number((version === '2' ? query.get('startAt') : query.get('nextPageToken')) ?? 0)
        const maxResults = Math.min(Number(query.get('maxResults') ?? 50), pageSize)
        const issues = found.slice(start, start + maxResults).map(issue => node(issue, version))
        const isLast = start + maxResults >= found.length
        return {
          status: 200,
          body: version === '2'
            ? { startAt: start, maxResults, total: found.length, issues }
            : { issues, isLast, ...(!isLast && { nextPageToken: String(start + maxResults) }) },
        }
      }

      if (method === 'POST' && rest === '/issue') {
        const fields = fieldsOf(body, version)
        if (typeof fields === 'string') return error(400, fields)
        if (asObject(asObject(asObject(body).fields).project).key !== project.key) return error(400, 'valid project is required')
        // A new issue always starts in the first state of the workflow.
        const issue = store.create(fields)
        return { status: 201, body: { id: String(issue.id), key: key(issue), self: node(issue, version).self } }
      }

      const [, name, action] = /^\/issue\/([^/]+)(\/transitions)?$/.exec(rest) ?? []
      if (!name) return unknown()
      const issue = store.all().find(entry => key(entry) === name || String(entry.id) === name)
      if (!issue) return error(404, 'Issue does not exist or you do not have permission to see it.')
      if (method === 'GET') {
        return { status: 200, body: action ? { transitions: transitions.filter(({ name }) => name !== issue.state) } : node(issue, version) }
      }
      if (method === 'POST' && action) {
        const { id } = asObject(asObject(body).transition)
        const transition = transitions.find(entry => entry.id === id)
        if (!transition) return error(400, `It seems that you have tried to perform an illegal workflow operation (${id}).`)
        store.update(issue.number, { state: transition.name })
        return { status: 204 }
      }
      if (method === 'PUT' && !action) {
        const fields = fieldsOf(body, version)
        if (typeof fields === 'string') return error(400, fields)
        store.update(issue.number, fields)
        return { status: 204 }
      }
      return unknown()
    },
  }
}
