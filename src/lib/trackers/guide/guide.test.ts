import { describe, expect, it } from 'vitest'
import { TRACKER_KINDS, TRACKERS } from '../trackers'
import { guidePage } from './docsPage'
import { completePlace, GUIDES, SYSTEMS, tokenPage, variantOf, webAddress } from './index'

const EMPTY = { address: '', project: '', account: '' }
const all = TRACKER_KINDS.flatMap(kind => GUIDES[kind].variants.map(variant => ({ kind, variant })))
const find = (kind: typeof TRACKER_KINDS[number], id: string) => GUIDES[kind].variants.find(variant => variant.id === id)!

describe('the variant', () => {
  it.each([
    ['github', '', '', 'cloud'],
    ['github', 'https://api.github.com', '', 'cloud'],
    ['github', 'https://api.harbor.ghe.com', '', 'residency'],
    ['github', 'https://github.company.example/api/v3', '', 'server'],
    ['github', 'https://ghe.com.evil.example', '', 'server'],
    ['gitlab', 'https://gitlab.com', '', 'cloud'],
    ['gitlab', 'https://harbor.gitlab-dedicated.com', '', 'server'],
    ['jira', '', '', 'cloud'],
    ['jira', 'https://harbor.atlassian.net', '', 'cloud'],
    ['jira', 'https://jira.company.example', '', 'server'],
    ['jira', 'https://jira.company.example', 'maya@harbor.example', 'cloud'],
    ['linear', 'https://api.linear.app', '', 'cloud'],
  ] as const)('of %s at "%s" with account "%s" is %s', (kind, address, account, expected) => {
    expect(variantOf(kind, { address, account })).toBe(expected)
  })
})

it.each([
  ['github', 'https://github.company.example:8443/api/v3', 'https://github.company.example:8443'],
  ['github', 'https://api.harbor.ghe.com', 'https://harbor.ghe.com'],
  ['github', 'https://api.github.com', 'https://github.com'],
  ['gitlab', 'https://company.example/gitlab/', 'https://company.example/gitlab'],
  ['gitlab', 'https://company.example/gitlab/api/v4', 'https://company.example/gitlab'],
  ['jira', 'https://harbor.atlassian.net/browse/HRB-1', 'https://harbor.atlassian.net'],
  ['jira', 'https://company.example/jira', 'https://company.example/jira'],
  ['gitlab', 'http://gitlab.company.example', ''],
  ['gitlab', 'https://user:pass@gitlab.company.example', ''],
  ['gitlab', 'javascript:alert(1)', ''],
] as const)('people open %s at "%s" under "%s"', (kind, address, expected) => {
  expect(webAddress(kind, address)).toBe(expected)
})

describe('the page for the token', () => {
  it('is on the server that was entered', () => {
    expect(tokenPage('gitlab', find('gitlab', 'server'), { ...EMPTY, address: 'https://company.example/gitlab' }))
      .toBe('https://company.example/gitlab/-/user_settings/personal_access_tokens?name=BeadSpec&scopes=read_api')
    expect(tokenPage('jira', find('jira', 'server'), { ...EMPTY, address: 'https://company.example/jira/' }))
      .toBe('https://company.example/jira/secure/ViewProfile.jspa')
    expect(tokenPage('github', find('github', 'residency'), { ...EMPTY, address: 'https://api.harbor.ghe.com', project: 'harbor & co/web' }))
      .toBe('https://harbor.ghe.com/settings/personal-access-tokens/new?name=BeadSpec&issues=read&target_name=harbor%20%26%20co')
  })

  it('is missing until the address is known', () => {
    for (const { kind, variant } of all) {
      const page = tokenPage(kind, variant, EMPTY)
      if (variant.id === 'cloud') expect(page).toMatch(/^https:\/\/(linear\.app|id\.atlassian\.com|github\.com|gitlab\.com)\//)
      else expect(page).toBeNull()
    }
  })
})

describe('commands to copy', () => {
  const commandsOf = (kind: typeof TRACKER_KINDS[number], id: string, place = EMPTY) => {
    const variant = find(kind, id)
    return variant.copy(completePlace(kind, variant, place)).commands.map(({ command }) => command).join('\n')
  }

  it('contain what was entered', () => {
    const commands = commandsOf('gitlab', 'server', { address: 'https://company.example/gitlab/', project: 'a/b/c', account: '' })
    expect(commands).toContain('bd config set gitlab.url "https://company.example/gitlab"')
    expect(commands).toContain('bd config set gitlab.project_id "a/b/c"')
    expect(commandsOf('github', 'residency', { ...EMPTY, address: 'https://api.harbor2.ghe.com' })).toContain('"https://api.harbor2.ghe.com"')
  })

  it('never contain anything that a terminal would run', () => {
    const commands = commandsOf('gitlab', 'server', { address: 'https://x.example/$(id)', project: 'a/b"; id; "', account: '' })
    expect(commands).not.toMatch(/\bid;|\$\(/)
  })

  it('say what they change, and never hold a token', () => {
    for (const { kind, variant } of all) {
      const { commands, variables } = variant.copy(completePlace(kind, variant, EMPTY))
      for (const { command, changes } of commands) {
        const isReading = /--dry-run$| teams$/.test(command)
        expect(changes === null, command).toBe(isReading)
        expect(command).not.toMatch(/token|api_key/)
      }
      expect(variables[0]).toEqual({ name: TRACKERS[kind].tokenVariable, value: null })
    }
    for (const { command } of SYSTEMS) expect(command?.('X') ?? 'read -rs').toContain('read -rs')
  })
})

it('every guide covers the common errors', () => {
  for (const { variant } of all) {
    const messages = variant.problems.map(({ message }) => message).join('\n')
    for (const part of ['does not accept the token', 'does not find this project', 'cannot be reached', 'certificate', 'proxy', 'no more requests']) {
      expect(messages, variant.name).toContain(part)
    }
  }
})

// After a change of the texts, run this file with -u.
it('the guide is the same in the user docs', async () => {
  await expect(guidePage()).toMatchFileSnapshot('../../../../docs-site/guide/features/connect-issue-tracker.md')
})
