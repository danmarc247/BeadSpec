import type { GitHubChange, GitHubSetup } from '../bindings'
import { CITY_NAME, CITY_PATH } from './gascity'

// The GitHub pack in the invented city. Nothing here reaches GitHub.

const RULES = 'config/github-intake/rules.toml'
const SERVICES = ['github-webhook', 'github-admin']

export function sampleGitHub(): GitHubSetup {
  const [webhook, admin] = SERVICES.map(name => ({ name, ready: true, reason: null, address: null }))
  return {
    running: true, webhook, admin, page: `http://127.0.0.1:8372/v0/city/${CITY_NAME}/svc/github-admin/`, missing: [],
    agents: ['harbor/lead', 'harbor/reviewer'], repositories: [], problem: null, status: 'GitHub App: not configured\n',
  }
}

const restart = SERVICES.map(name => `gc --city ${CITY_PATH} service restart ${name}`).join('\n')
const RESTARTS = 'The two services restart, so that they read the rules again.'

/** What the real plan says, for the same change. */
export function gitHubPlan(change: GitHubChange): { command: string; changes: string[]; done: string } {
  switch (change.kind) {
    case 'restart': return { command: restart, changes: [], done: 'The services were restarted.' }
    case 'save': return {
      command: restart, done: `${change.repository} is connected.`,
      changes: [`${RULES} of the city sends comments with ${change.address} in ${change.repository} to ${change.agent}.`, RESTARTS],
    }
    case 'forget': return { command: restart, changes: [`${change.repository} is taken out of ${RULES} of the city.`, RESTARTS], done: `${change.repository} is no longer connected.` }
  }
}

export function applyGitHub(github: GitHubSetup, change: GitHubChange) {
  if (change.kind === 'restart') return
  const name = change.repository
  const old = github.repositories.find(repository => repository.name === name)
  const others = github.repositories.filter(repository => repository !== old)
  if (change.kind === 'forget') {
    github.repositories = others
    return
  }
  const [rig, agent] = change.agent.split('/')
  const agents = [...(old?.agents ?? []).filter(({ address }) => address !== change.address), { address: change.address, agent }]
  github.repositories = [...others, { name, rig, users: change.users, installation: change.installation, agents }]
}
