import type { CataloguePack, CityPack, PackContents, PackLookup, PackRef, PackRun, PackScope, RunMoment } from '../../../bindings'
import type { IconName } from '../../ui/Icon'
import { whenText } from '../orders/orderText'

/** One entry of the registry with everything that is known about it. */
export interface PackRow {
  pack: CataloguePack
  /** Of the newest version. Undefined while it is being read. */
  lookup: PackLookup | undefined
  /** Where the open city uses it. */
  used: CityPack[]
}

export const packKey = ({ source, commit }: Pick<PackRef, 'source' | 'commit'>) => `${source} ${commit}`

export const newestRef = ({ source, releases: [newest] }: CataloguePack): PackRef => ({ source, commit: newest.commit, hash: newest.hash })

/** The same folder can be written with and without the slash at the end. */
const place = (source: string) => source.replace(/\/+$/, '').toLowerCase()
export const samePack = (a: string, b: string) => place(a) === place(b)

export function packRows(packs: readonly CataloguePack[], lookups: ReadonlyMap<string, PackLookup>, used: readonly CityPack[]): PackRow[] {
  return packs.map(pack => ({
    pack,
    lookup: lookups.get(packKey(newestRef(pack))),
    used: used.filter(({ source }) => samePack(source, pack.source)),
  }))
}

/** Who lists the pack and who made it. */
export function originOf({ registry, maintained, publisher }: CataloguePack): string {
  if (registry !== null) return `From the registry ${registry}${publisher ? `, by ${publisher}` : ''}`
  return maintained ? 'Made by Gas City' : `From the community${publisher ? `, by ${publisher}` : ''}`
}

/** The public registry lists it, but its files are gone. Another registry can list private repositories. */
export const isGone = ({ pack, lookup }: PackRow) => pack.registry === null && lookup?.problem === 'gone'

// ── Versions ──────────────────────────────────────────────────────────────────

/** The version in the words of the registry. A pack can be fixed to a commit, which only the registry can name. */
export function versionOf({ version, commit }: Pick<CityPack, 'version' | 'commit'>, pack?: CataloguePack): string | null {
  const release = pack?.releases.find(entry => entry.commit === commit)
  if (release) return release.version
  if (version && !version.startsWith('sha:')) return version
  return commit ? `commit ${commit.slice(0, 7)}` : null
}

/** The newest version, when the city has an older one of the same registry entry. */
export function updateFor(used: CityPack, pack: CataloguePack | undefined): string | null {
  if (!pack) return null
  const at = pack.releases.findIndex(({ commit, version }) => commit === used.commit || version === used.version)
  return at > 0 ? pack.releases[0].version : null
}

export const scopeText = (scope: PackScope): string =>
  scope.kind === 'city' ? 'Whole city' : scope.kind === 'rig' ? `Only ${scope.rig}` : 'Every new rig'

// ── What a pack adds ──────────────────────────────────────────────────────────

export type PartKind = 'agents' | 'formulas' | 'orders' | 'commands' | 'skills' | 'services'

export const PARTS: readonly { kind: PartKind; one: string; several: string; icon: IconName; meaning: string }[] = [
  { kind: 'agents', one: 'agent', several: 'agents', icon: 'Bot', meaning: 'Workers with a task of their own. They work when they are given something to do.' },
  { kind: 'formulas', one: 'formula', several: 'formulas', icon: 'Workflow', meaning: 'Recipes with steps, which agents follow.' },
  { kind: 'orders', one: 'order', several: 'orders', icon: 'CalendarClock', meaning: 'Work that starts on a schedule or when something happens.' },
  { kind: 'commands', one: 'command', several: 'commands', icon: 'Terminal', meaning: 'New commands of gc, for a terminal and for agents.' },
  { kind: 'skills', one: 'skill', several: 'skills', icon: 'GraduationCap', meaning: 'Instructions that a coding tool reads when it needs them.' },
  { kind: 'services', one: 'background service', several: 'background services', icon: 'ServerCog', meaning: 'Programs that keep running, for example to receive messages.' },
]

export interface Part { name: string; description: string | null; note?: string }

/** Formulas that only serve others are no reason to add a pack, so they are not counted. */
export function partsOf(contents: PackContents, kind: PartKind): Part[] {
  switch (kind) {
    case 'agents':
      return contents.agents.map(({ name, description, always_on }) => ({ name, description, note: always_on ? 'Always running' : undefined }))
    case 'formulas':
      return contents.formulas.filter(({ internal }) => !internal)
    case 'orders':
      return contents.orders.map(({ name, description, trigger, when }) => ({ name, description, note: whenText({ trigger: trigger ?? '', when }) }))
    default:
      return contents[kind]
  }
}

export interface PartCount { kind: PartKind; icon: IconName; text: string }

export function partCounts(contents: PackContents): PartCount[] {
  return PARTS.flatMap(({ kind, one, several, icon }) => {
    const count = partsOf(contents, kind).length
    return count === 0 ? [] : [{ kind, icon, text: `${count} ${count === 1 ? one : several}` }]
  })
}

/** The picture of a pack: what it is mostly about. */
export function packIcon(contents: PackContents | null | undefined): IconName {
  if (!contents) return 'Package'
  if (contents.services.length > 0) return 'Plug'
  const kinds = PARTS.map(({ kind, icon }) => ({ icon, count: partsOf(contents, kind).length }))
  const most = kinds.reduce((best, entry) => (entry.count > best.count ? entry : best))
  return most.count > 0 ? most.icon : 'Package'
}

// ── What runs ─────────────────────────────────────────────────────────────────

/** In these moments something runs that no one asked for right then. */
const AUTOMATIC: ReadonlySet<RunMoment> = new Set(['at_once', 'always_on', 'schedule', 'repeatedly'])
export const isAutomatic = ({ moment }: Pick<PackRun, 'moment'>) => AUTOMATIC.has(moment)

export const MOMENTS: readonly { moment: RunMoment; title: string; text: string; icon: IconName }[] = [
  { moment: 'at_once', title: 'As soon as the city has it', text: 'Starts some seconds after the pack was added to a running city, and with every start of the city. This also happens while the city is paused.', icon: 'Play' },
  { moment: 'always_on', title: 'All the time', text: 'The city keeps these agents running. They use your AI account and can cost money.', icon: 'Bot' },
  { moment: 'schedule', title: 'On a schedule', text: 'Runs when its order is due, while the city is on.', icon: 'CalendarClock' },
  { moment: 'repeatedly', title: 'Again and again', text: 'Short checks that the city makes while it is on.', icon: 'RefreshCw' },
  { moment: 'with_agent', title: 'When an agent works', text: 'Runs when an agent starts or ends, or while its coding tool works.', icon: 'SquareTerminal' },
  { moment: 'on_request', title: 'Only when asked', text: 'Runs when a person or an agent uses the command, and checks when gc doctor runs.', icon: 'MousePointerClick' },
]

export interface RunGroup { moment: RunMoment; title: string; text: string; icon: IconName; runs: PackRun[] }

export function runGroups(runs: readonly PackRun[]): RunGroup[] {
  return MOMENTS.flatMap(entry => {
    const own = runs.filter(({ moment }) => moment === entry.moment)
    return own.length === 0 ? [] : [{ ...entry, runs: own }]
  })
}

const RUN_KINDS: Record<PackRun['kind'], string> = {
  service: 'Service', agent: 'Agent', order: 'Order', all_agents: 'Every agent of the city', runtime: 'Runtime', provider: 'Provider',
  mcp_server: 'MCP server', hook: 'Hook', command: 'Command', check: 'Check',
}
export const runName = ({ kind, name }: Pick<PackRun, 'kind' | 'name'>) => (kind === 'all_agents' ? RUN_KINDS[kind] : `${RUN_KINDS[kind]} ${name}`)

/** The short answer to "does it do something on its own?" for a list. */
export function automaticText(contents: PackContents): string | null {
  const has = (moment: RunMoment) => contents.runs.some(run => run.moment === moment)
  if (has('always_on')) return 'Keeps an agent running'
  if (has('at_once')) return 'Runs in the background'
  if (has('schedule') || has('repeatedly')) return 'Runs on a schedule'
  return null
}

// ── Compatibility ─────────────────────────────────────────────────────────────

const numbers = (version: string) => version.split('.').map(part => parseInt(part, 10) || 0)

/**
 * Gas City ignores this setting of a pack, so BeadSpec+ compares it. Only ">=" is understood;
 * anything else is shown as it is and does not stop anyone.
 */
export function needsNewerGc(required: string | null, installed: string | null): string | null {
  const least = /^>=\s*(\d+(?:\.\d+)*)$/.exec(required?.trim() ?? '')?.[1]
  if (!least || !installed) return null
  const [want, have] = [numbers(least), numbers(installed.replace(/^\D+/, ''))]
  for (let i = 0; i < Math.max(want.length, have.length); i++) {
    const difference = (have[i] ?? 0) - (want[i] ?? 0)
    if (difference !== 0) return difference < 0 ? least : null
  }
  return null
}
