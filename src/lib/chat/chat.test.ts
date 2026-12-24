import { describe, expect, it } from 'vitest'
import type { ChatBlocker, ChatProblem } from '../../bindings'
import { wordingFor } from '../help'
import { botNameFor, PUBLIC_POSTING, SLACK_PERMISSIONS, slackManifest } from './manifest'
import { explainBlocker, explainProblem, PROFILE_LINE, TOOL_LINKS } from './problems'
import { USE_CASES } from './useCases'

const PROBLEMS: ChatProblem[] = [
  'no_go', 'old_go', 'build_failed', 'values_missing', 'wrong_app_token', 'app_token_refused', 'no_connection', 'wrong_workspace',
  'city_not_ready', 'delivery_failed', 'service_stopped', 'no_route', 'wrong_name',
]
const BLOCKERS: ChatBlocker[] = ['windows', 'no_city', 'no_gas_city', 'bad_config', 'no_service_manager', 'no_service', 'no_agents']

describe('the text for the Slack app', () => {
  const manifest = (everywhere: boolean) => JSON.parse(slackManifest('port-city-agents', everywhere))

  it('uses Socket Mode, so that nothing has to be reachable from outside', () => {
    const { settings, features } = manifest(false)
    expect(settings.socket_mode_enabled).toBe(true)
    expect(JSON.stringify(settings)).not.toContain('request_url')
    expect(features.bot_user.display_name).toBe('port-city-agents')
    // Without it, Slack shows no field to write a direct message to the bot.
    expect(features.app_home).toMatchObject({ messages_tab_enabled: true, messages_tab_read_only_enabled: false })
  })

  it('asks only for the permissions that the page explains', () => {
    expect(manifest(false).oauth_config.scopes.bot).toEqual(SLACK_PERMISSIONS.map(({ scope }) => scope).sort())
    expect(manifest(false).oauth_config.scopes.bot).not.toContain(PUBLIC_POSTING.scope)
    expect(manifest(true).oauth_config.scopes.bot).toContain(PUBLIC_POSTING.scope)
  })

  it('makes a bot name that Slack accepts', () => {
    for (const city of ['port-city', 'Größe & Söhne', 'x'.repeat(200), '???']) {
      const name = botNameFor(city)
      expect(name.length, city).toBeLessThanOrEqual(35)
      expect(name, city).toMatch(/^[a-z0-9][a-z0-9._-]*$/)
    }
    expect(botNameFor('Größe & Söhne')).toBe('grosse-sohne-agents')
  })
})

describe('what is wrong and what to do', () => {
  it.each(PROBLEMS)('explains %s to both readers', problem => {
    const { title, text, link } = explainProblem(problem)
    expect(title).not.toBe('')
    for (const role of ['manager', 'developer'] as const) expect(wordingFor(text, role).length).toBeGreaterThan(30)
    expect(wordingFor(text, 'manager')).not.toMatch(/`|\.log|city\.toml/)
    if (link) expect(new URL(link.url).protocol).toBe('https:')
  })

  it.each(BLOCKERS)('explains %s', blocker => {
    const { title, text } = explainBlocker(blocker)
    expect(title).not.toBe('')
    expect(wordingFor(text, 'manager')).not.toContain('`')
  })

  it('names variables in the line for the profile, and no values', () => {
    expect(PROFILE_LINE).toContain('SLACK_BOT_TOKEN')
    expect(PROFILE_LINE).not.toMatch(/xox|xapp|T0/)
  })

  it('links to the official page of every program that can be missing', () => {
    expect(Object.keys(TOOL_LINKS).sort()).toEqual(['curl', 'git', 'go', 'jq'])
  })
})

it('has an example and its conditions for every use', () => {
  expect(new Set(USE_CASES.map(({ id }) => id)).size).toBe(USE_CASES.length)
  for (const { id, lines, needs } of USE_CASES) {
    expect(lines.length, id).toBeGreaterThan(0)
    expect(wordingFor(needs, 'manager'), id).not.toContain('`')
  }
})
