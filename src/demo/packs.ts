import type { CataloguePack, CityPack, PackAccess, PackChange, PackContents, PackFileChange, PackIssue, PackLookup, PackMove, PackRegistry, PackRun, SectionInfo } from '../bindings'
import { demoSettings, editedSettings, settingsFiles } from './citySettings'
import { hoursAgo } from './data'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'

const commit = (text: string) => [...text].reduce((hash, letter) => `${hash}${letter.charCodeAt(0).toString(16)}`, '').padEnd(40, '4c1d9e07b3').slice(0, 40)
const REPOSITORY = 'https://github.com/gastownhall/gascity-packs/tree/main/'

interface DemoPack {
  name: string
  description: string
  versions: [version: string, description: string][]
  contents: Partial<PackContents> | 'gone'
  publisher?: string
  source?: string
  featured?: boolean
}

const part = (names: string, description: string | null = null) => names.split(' ').map(name => ({ name, description }))
const named = (entries: Record<string, string>) => Object.entries(entries).map(([name, description]) => ({ name, description }))
const agents = (entries: Record<string, string>, scope = 'rig') => named(entries).map(entry => ({ ...entry, scope, provider: null, always_on: false }))
const formulas = (entries: Record<string, string>) => named(entries).map(entry => ({ ...entry, internal: false }))
const run = (moment: PackRun['moment'], kind: PackRun['kind'], name: string, command: string, file = 'pack.toml'): PackRun => ({ moment, kind, name, command, file })
const commandRuns = (names: string) => names.split(' ').map(name => run('on_request', 'command', name, `commands/${name}`, 'commands/'))
const checkRuns = (names: string) => names.split(' ').map(name => run('on_request', 'check', name, `doctor/${name}`, 'doctor/'))
const gascity = () => [{ name: 'gc', source: `${REPOSITORY}gascity`, commit: commit('gascity 0.1.7') }]

const SLACK_COMMANDS = 'bind-channel bind-dm bind-company-agent list-bindings post-message reply status test-connection'

/** Real packs of the public registry, with short texts of our own. */
const PACKS: DemoPack[] = [
  {
    name: 'gascity', featured: true, description: 'The standard way to build something with agents: from requirements to a reviewed result.',
    versions: [['0.1.7', 'Better checks between the steps.'], ['0.1.6', 'Reviews can ask for changes twice.'], ['0.1.4', 'Adds build-from-plan.'], ['0.1.0', 'First version.']],
    contents: {
      formulas: [
        ...formulas({
          'build-basic': 'From requirements to a reviewed change.', 'build-from-plan': 'Starts with an approved plan.', 'design-review': 'Reviews a design until it is approved or blocked.',
          'fix-loop': 'Repeats fix and review until the review passes.', 'code-review': 'One review of a finished change.', 'do-work': 'Works on one bead in a folder of its own.',
          'decompose': 'Splits a plan into beads.', 'publish': 'Opens a pull request for reviewed work.',
        }),
        { name: 'build-base', description: 'Shared steps of the builds.', internal: true },
      ],
      commands: named({ claim: 'Takes the next bead for the agent that asks.' }), skills: named({ 'gas-city-work': 'How an agent reports the result of a step.' }),
      runs: commandRuns('claim'),
    },
  },
  {
    name: 'superpowers', description: 'The Superpowers method: think first, plan, build with tests, review.',
    versions: [['0.1.1', 'Uses the newer gascity pack.'], ['0.1.0', 'First version.']],
    contents: {
      agents: agents({
        brainstorming: 'Finds out what is really needed.', 'writing-plans': 'Writes the plan in small steps.', 'plan-reviewer': 'Checks the plan before work starts.', implementer: 'Does one task at a time, tests first.',
        'spec-reviewer': 'Compares the result with the requirements.', 'code-quality-reviewer': 'Looks at the quality of the code.', 'code-reviewer': 'Reviews the whole change.', 'review-fixer': 'Works on the findings of a review.', finisher: 'Cleans up and hands the change over.',
      }),
      formulas: formulas({ 'superpowers-build': 'The whole method in one run.', 'superpowers-development': 'Builds one issue that already exists.', 'superpowers-planning': 'Only the plan.', 'superpowers-review': 'Only the reviews.' }),
      skills: part('brainstorming writing-plans test-driven-development systematic-debugging'), imports: gascity(),
    },
  },
  {
    name: 'gastown', featured: true, description: 'A whole town: a mayor who plans, workers who build and a refinery that merges.',
    versions: [['0.1.3', 'Calmer patrols.'], ['0.1.2', 'First version in the registry.']],
    contents: {
      agents: [
        ...agents({ mayor: 'Plans the work and talks to you.', deacon: 'Looks after the other agents.', boot: 'Restarts the deacon.' }, 'city').map(agent => ({ ...agent, always_on: true })),
        ...agents({ witness: 'Watches the workers of one project.' }).map(agent => ({ ...agent, always_on: true })),
        ...agents({ polecat: 'Works on one bead and then ends.', refinery: 'Merges finished work.', crew: 'A worker for you personally.' }),
      ],
      formulas: formulas({ 'polecat-work': 'One bead, from start to merge.', 'refinery-merge': 'Checks and merges finished work.', 'town-shutdown': 'Ends all sessions in order.' }),
      orders: [{ name: 'digest', description: 'Writes a summary of the day.', trigger: 'cron', when: '0 18 * * *', formula: 'digest' }],
      commands: named({ status: 'Shows the state of the town.' }), checks: part('check-scripts'),
      runs: [
        ...['mayor', 'deacon', 'boot', 'witness'].map(name => run('always_on', 'agent', name, '[[named_session]] mode = "always"')),
        run('schedule', 'order', 'digest', 'formula digest', 'orders/digest.toml'),
        run('with_agent', 'agent', 'polecat', 'assets/scripts/worktree-setup.sh', 'agents/polecat/agent.toml'),
        run('with_agent', 'all_agents', 'session_live', 'assets/scripts/tmux-theme.sh'),
        ...commandRuns('status'), ...checkRuns('check-scripts'),
      ],
    },
  },
  {
    name: 'slack-full', featured: true, description: 'Connects a city to Slack: agents answer in channels and direct messages.',
    versions: [['0.2.0', 'Files can be sent in both directions.'], ['0.1.1', 'Direct messages.'], ['0.1.0', 'First version.']],
    contents: {
      services: part('slack'), commands: SLACK_COMMANDS.split(' ').map(name => ({ name, description: name === 'post-message' ? 'Writes a message into a channel.' : name === 'bind-channel' ? 'Connects a channel with an agent.' : null })),
      checks: part('binaries env python'), runs: [run('at_once', 'service', 'slack', './adapter/run.sh'), ...commandRuns(SLACK_COMMANDS), ...checkRuns('binaries env python')],
      readme: '# Slack for Gas City\n\nAgents read and write in Slack.\n\n## What you need\n\n- a Slack workspace in which you may add an app\n- Python 3.11 or newer\n\n## First steps\n\n1. Add the pack to the city.\n2. Create the Slack app and enter its tokens.\n3. Connect a channel with an agent.\n',
    },
  },
  {
    name: 'discord', description: 'Connects a city to Discord, with slash commands and direct messages.', versions: [['0.1.1', 'First version in the registry.']],
    contents: {
      services: part('discord-interactions discord-admin discord-gateway'), commands: part('bind-channel bind-dm post-message status'), formulas: formulas({ 'fix-from-discord': 'Turns a message into a fix.' }), checks: part('jq openssl python'),
      runs: [...['discord-interactions', 'discord-admin', 'discord-gateway'].map(name => run('at_once', 'service', name, 'python3 -u scripts/discord_intake_service.py')), ...commandRuns('bind-channel bind-dm post-message status'), ...checkRuns('jq openssl python')],
    },
  },
  {
    name: 'github', description: 'Starts work from comments on GitHub issues and pull requests.', versions: [['0.1.1', 'First version in the registry.']],
    contents: { services: part('github-webhook github-admin'), commands: part('comment-issue list-repositories status'), formulas: formulas({ 'fix-issue': 'Fixes a GitHub issue and answers there.' }), checks: part('openssl python'), runs: [...['github-webhook', 'github-admin'].map(name => run('at_once', 'service', name, 'python3 -u scripts/github_intake_service.py')), ...commandRuns('comment-issue list-repositories status')] },
  },
  {
    name: 'oversight-rig', description: 'A project lead for each rig, who looks at open work and reports to you.', versions: [['0.1.0', 'First version.']],
    contents: {
      agents: agents({ 'project-lead': 'Sorts open work and reports what is stuck.' }).map(agent => ({ ...agent, always_on: true })),
      orders: [
        { name: 'escalate-rollups', description: 'Sends you urgent reports.', trigger: 'condition', when: null, formula: null },
        { name: 'patrol-project-leads', description: 'Reminds every project lead of its round.', trigger: 'cooldown', when: '15m', formula: null },
      ],
      runs: [
        run('always_on', 'agent', 'project-lead', '[[named_session]] mode = "always"'), run('schedule', 'order', 'escalate-rollups', 'bash assets/scripts/deliver-rollup.sh', 'orders/escalate-rollups.toml'),
        run('schedule', 'order', 'patrol-project-leads', 'bash assets/scripts/nudge-project-leads.sh', 'orders/patrol-project-leads.toml'), run('repeatedly', 'order', 'escalate-rollups', 'bash assets/scripts/has-undelivered-escalates.sh', 'orders/escalate-rollups.toml'),
      ],
    },
  },
  { name: 'pr-pipeline', description: 'Prepares pull requests: small steps, checks and a description.', versions: [['0.1.0', 'First version.']], contents: { formulas: formulas({ 'pr-prepare': 'Makes a branch ready for review.', 'pr-review': 'Reviews an open pull request.' }), commands: part('pr/blast-radius pr/status'), runs: commandRuns('pr/blast-radius pr/status') } },
  { name: 'runtime-cloudflare', description: 'Runs agents on Cloudflare instead of on this computer.', versions: [['0.1.0', 'First version.']], contents: { requires_gc: '>=9.0.0', runs: [run('with_agent', 'runtime', 'cloudflare', 'gc-runtime-cloudflare')] } },
  { name: 'demo-user/night-shift', publisher: 'demo-user', source: 'https://github.com/demo-user/night-shift', description: 'Two agents that work through small issues at night.', versions: [['0.1.0', 'First version.']], contents: 'gone' },
]

const EMPTY: PackContents = {
  name: null, requires_gc: null, hash_matches: true, hash: 'sha256:demo', agents: [], orders: [], formulas: [], commands: [], skills: [], services: [], checks: [], imports: [], runs: [], readme: null,
}

const CATALOGUE: CataloguePack[] = PACKS.map(({ name, description, versions, publisher, source, featured = false }) => ({
  id: name, registry: null, name, description, featured, source: source ?? `${REPOSITORY}${name}`, publisher: publisher ?? 'Gas City', maintained: !publisher, import_name: name === 'gascity' ? 'gc' : name.replace(/^.*\//, ''),
  releases: versions.map(([version, text]) => ({ version, commit: commit(`${name} ${version}`), hash: 'sha256:demo', description: text })),
}))

/** A registry of the invented team, with one pack in a private repository. */
const TEAM: PackRegistry = { name: 'team', source: 'https://packs.example.org/registry.toml', preset: false, count: 1, read_at: hoursAgo(0.1), problem: null }
const TEAM_PACK: CataloguePack = {
  id: 'team:harbor-watch', registry: 'team', name: 'harbor-watch', import_name: 'harbor-watch', description: 'Checks of the harbor team before a release.', source: 'https://git.example.org/harbor/packs.git//harbor-watch',
  publisher: 'Harbor team', maintained: false, featured: false, releases: [{ version: '1.0.0', commit: commit('harbor-watch 1.0.0'), hash: null, description: 'First version.' }],
}
/** What Gas City finds in repositories that no registry lists. */
const PRIVATE: Partial<PackContents> = {
  agents: agents({ lookout: 'Reads the logs of the harbor.' }), orders: [{ name: 'night-check', description: 'Checks the harbor at night.', trigger: 'cron', when: '0 2 * * *', formula: null }],
  runs: [run('schedule', 'order', 'night-check', 'sh scripts/night-check.sh', 'orders/night-check.toml')],
}

const CORE = '5618ef7125124542c1765d6cfe50dfcd975b126a'
const builtIn = (name: string, path: string): CityPack => ({
  name, scope: { kind: 'city' }, source: `https://github.com/gastownhall/gascity/tree/main/${path}`, constraint: `sha:${CORE}`, version: `sha:${CORE}`, commit: CORE, local: false, built_in: true,
})
const inCity = (name: string, version: string, scope: CityPack['scope'], constraint: string): CityPack => {
  const pack = CATALOGUE.find(entry => entry.name === name)!
  return { name: pack.import_name, scope, source: pack.source, constraint, version, commit: commit(`${name} ${version}`), local: false, built_in: false }
}

// ── Changes, like gc writes them ──────────────────────────────────────────────

const sameScope = (a: CityPack['scope'], b: CityPack['scope']) => JSON.stringify(a) === JSON.stringify(b)
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function changed(packs: CityPack[], change: PackChange): CityPack[] {
  if (change.kind === 'repair' || change.kind === 'settings') return packs
  const others = packs.filter(pack => !(pack.name === change.name && sameScope(pack.scope, change.scope)))
  if (change.kind === 'remove') return others
  const release = CATALOGUE.find(pack => pack.source === change.source)?.releases.find(entry => entry.commit === change.commit)
  const pack: CityPack = {
    name: change.name, scope: change.scope, source: change.source, commit: change.commit, version: release?.version ?? `sha:${change.commit}`, local: false, built_in: false,
    constraint: change.version ?? (release ? `^${release.version.split('.').slice(0, 2).join('.')}` : `sha:${change.commit}`),
  }
  return change.kind === 'add' ? [...packs, pack] : packs.map(entry => (others.includes(entry) ? entry : pack))
}

function commandsOf(change: PackChange): string[][] {
  if (change.kind === 'repair') return [['import', 'install']]
  if (change.kind === 'settings') return []
  const rig = change.scope.kind === 'rig' ? ['--rig', change.scope.rig] : []
  if (change.kind === 'add') return [[...rig, 'import', 'add', change.source, '--name', change.name, ...(change.version ? ['--version', change.version] : [])]]
  return [[...(change.kind === 'remove' ? rig : []), 'import', change.kind === 'update' ? 'upgrade' : 'remove', change.name]]
}

function filesOf(before: CityPack[], after: CityPack[]): PackFileChange[] {
  const entry = (pack: CityPack, key: string) => `  [${key}.${pack.name}]\n    source = "${pack.source}"\n    version = "${pack.constraint}"`
  const texts = (packs: CityPack[]) => ({
    'pack.toml': ['[pack]', '  name = "port-city"', '  schema = 2', '', '[imports]', ...packs.filter(({ scope }) => scope.kind === 'city').map(pack => entry(pack, 'imports'))].join('\n'),
    'city.toml': ['[workspace]', '  provider = "claude"', '', '[[rigs]]', '  name = "harbor"', ...packs.filter(({ scope }) => scope.kind === 'rig').map(pack => entry(pack, 'rigs.imports'))].join('\n'),
    'packs.lock': ['schema = 1', ...packs.map(pack => `\n[packs."${pack.source}"]\nversion = "${pack.version}"\ncommit = "${pack.commit}"`)].join('\n'),
  })
  const [old, now] = [texts(before), texts(after)]
  return (['pack.toml', 'city.toml', 'packs.lock'] as const).filter(name => old[name] !== now[name]).map(name => ({ name, before: `${old[name]}\n`, after: `${now[name]}\n` }))
}

type PackHandlers = Pick<CommandHandlers, 'getPackCatalogue' | 'readPackContents' | 'listCityPacks' | 'previewPackChange' | 'applyPackChange' | 'undoPackChange' | 'changePackRegistry' | 'listPackAccess' | 'savePackToken' | 'discardPackToken' | 'getCitySettings'>

/** The registry of packs, and the packs and settings of the invented city. */
export function createPackHandlers(option: DemoOptions['packs'], info: (path: string) => SectionInfo): PackHandlers {
  const offline = 'There is no connection to the registry'
  let packs: CityPack[] = [builtIn('bd', 'examples/bd'), builtIn('core', 'internal/bootstrap/packs/core')]
  if (option !== 'none') packs.push(inCity('gascity', '0.1.6', { kind: 'city' }, '^0.1'), inCity('superpowers', '0.1.1', { kind: 'rig', rig: 'harbor' }, '^0.1'))
  let issues: PackIssue[] = option === 'broken' ? [{ code: 'cache-worktree-dirty', pack: 'gc', scope: { kind: 'city' }, text: 'cached repository has local worktree changes' }] : []

  let registries: PackRegistry[] = [TEAM]
  let access: PackAccess[] = [{ address: 'git.example.org/harbor', username: 'x-access-token', kind: 'variable', value: 'HARBOR_PACKS_TOKEN', everywhere: true, from_environment: false }]
  const isPrivate = (source: string) => !CATALOGUE.some(pack => pack.source === source)
  const newest = (change: PackChange) => (change.kind === 'add' || change.kind === 'update' ? change.commit ?? commit(`newest ${change.source}`) : null)

  let settings = demoSettings()
  let count = 0
  let tried: { id: string; change: PackChange; after: CityPack[]; settings: typeof settings } | null = null
  let last: { change: PackChange; at: string; before: CityPack[]; settings: typeof settings } | null = null
  const undo = () => last && { change: last.change, at: last.at, interrupted: false }

  const lookup = (source: string, wanted: string): PackLookup => {
    const at = CATALOGUE.findIndex(pack => pack.source === source)
    const contents = at < 0 ? 'gone' : PACKS[at].contents
    const answer = { source, commit: wanted, contents: null, detail: null }
    if (option === 'no-git') return { ...answer, problem: 'no_git' }
    if (isPrivate(source)) return { ...answer, problem: null, contents: { ...EMPTY, name: source.replace(/^.*\//, ''), hash_matches: null, ...PRIVATE } }
    if (contents === 'gone') return { ...answer, problem: 'gone', detail: `fatal: remote error: upload-pack: not our ref ${wanted}` }
    return { ...answer, problem: null, contents: { ...EMPTY, name: CATALOGUE[at].name, ...contents } }
  }

  return {
    getPackCatalogue: () => {
      const own = { registries, registries_problem: null }
      const listed = registries.includes(TEAM) ? [TEAM_PACK] : []
      if (option === 'unreachable') return { packs: [], read_at: null, problem: offline, registries: registries.map(entry => ({ ...entry, count: 0, read_at: null, problem: offline })), registries_problem: null }
      if (option === 'saved') return { packs: [...CATALOGUE, ...listed], read_at: hoursAgo(52), problem: offline, ...own }
      return { packs: [...CATALOGUE, ...listed], read_at: hoursAgo(0.1), problem: null, ...own }
    },
    changePackRegistry: (name, source, check) => {
      if (source !== null && check && /missing/.test(source)) return fail('The list cannot be used: fetching registry catalog: HTTP 404')
      registries = registries.filter(entry => entry.name !== name).concat(source === null ? [] : [{ name, source, preset: false, count: 0, read_at: hoursAgo(0), problem: null }])
      return null
    },
    listPackAccess: () => access,
    savePackToken: () => {
      access = [...access, { address: 'packs.example.org', username: 'x-access-token', kind: 'token', value: '/home/demo/.gc/pack-tokens/1', everywhere: false, from_environment: false }]
      return '/home/demo/.gc/pack-tokens/1'
    },
    discardPackToken: () => {
      access = access.filter(({ kind }) => kind !== 'token')
      return null
    },
    readPackContents: wanted => wanted.map(pack => (isPrivate(pack.source)
      ? { source: pack.source, commit: pack.commit, contents: null, problem: 'gone', detail: 'fatal: repository not found' }
      : lookup(pack.source, pack.commit))),
    listCityPacks: path => ({ info: info(path), packs, issues, checked: true, undo: undo() }),
    getCitySettings: path => ({ ...settings, info: info(path), undo: undo() }),
    previewPackChange: async (_, asked) => {
      const wanted = asked as PackChange
      const change = wanted.kind === 'add' || wanted.kind === 'update' ? { ...wanted, commit: newest(wanted) } : wanted
      await wait(600)
      const after = changed(packs, change)
      const id = String(++count)
      const edited = change.kind === 'settings' ? editedSettings(settings, change.edits) : settings
      tried = { id, change, after, settings: edited }
      const noAccess = change.kind === 'add' && /closed\.example/.test(change.source) && !access.some(({ kind }) => kind === 'token')
      const refused = noAccess ? { reason: 'needs_access' as const, detail: 'gc import add: authentication required for closed.example.org (no credential rule matches closed.example.org)' }
        : change.kind === 'settings' && change.edits.some(edit => edit.kind === 'values' && edit.values.some(({ key }) => key.startsWith('events.mirror.'))) ? { reason: 'unknown_setting' as const, detail: 'city.toml: unknown field "events.mirror"' }
        : option === 'refused' ? { reason: 'invalid' as const, detail: 'gc config show: pack requires city agent "harbourmaster" — include a pack that provides it' } : null
      return {
        id, commands: commandsOf(change), refused, broken: null,
        files: refused || change.kind === 'repair' ? [] : change.kind === 'settings' ? settingsFiles(settings, edited) : filesOf(packs, after),
        contents: refused || (change.kind !== 'add' && change.kind !== 'update') ? [] : [lookup(change.source, change.commit!)],
        packs: refused ? [] : after.flatMap((pack): PackMove[] => {
          const old = packs.find(entry => entry.source === pack.source)
          return old?.commit === pack.commit ? [] : [{ source: pack.source, from: old?.version ?? null, from_commit: old?.commit ?? null, to: pack.version, to_commit: pack.commit }]
        }).concat(packs.filter(pack => !after.some(entry => entry.source === pack.source)).map(pack => ({ source: pack.source, from: pack.version, from_commit: pack.commit, to: null, to_commit: null }))),
      }
    },
    applyPackChange: async (_, id) => {
      if (tried?.id !== id) return fail('This preview is no longer current. Look at the change again')
      await wait(900)
      if (option === 'taken-back') return { undone: 'gc import add: no space left on device', broken: null }
      const { change, after, settings: edited } = tried
      tried = null
      issues = []
      if (change.kind !== 'repair') last = { change, at: hoursAgo(0), before: packs, settings }
      packs = after
      settings = edited
      return { undone: null, broken: null }
    },
    undoPackChange: () => {
      if (!last) return fail('The settings of the city were changed since then, so this can no longer be undone')
      packs = last.before
      settings = last.settings
      last = null
      return { undone: null, broken: null }
    },
  }
}
