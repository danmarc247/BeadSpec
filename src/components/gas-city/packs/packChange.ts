import type {
  CataloguePack, CityPack, CitySummary, DiffHunk, GcInstall, PackChange, PackContents, PackFileChange, PackLookup, PackPreview, PackRefusalReason, PackRun, PackScope, PackWanted,
} from '../../../bindings'
import { diffSequence } from '../../../lib/openspec/diff'
import { hostOf } from '../shared/commands'
import { isAutomatic, packKey, scopeText, type PackRow } from './packModel'

/** BeadSpec+ runs `gc` for a change only on this computer. Elsewhere it shows the command. */
export const canChange = (city: CitySummary | null, gc: GcInstall): boolean =>
  city !== null && gc.found && city.state !== 'missing' && hostOf(city.path) === null

/** Where the city does not have the pack yet. A background service is only allowed for the whole city. */
export function freeScopes({ used, lookup }: PackRow, city: CitySummary): PackScope[] {
  const has = (scope: PackScope) => used.some(entry => JSON.stringify(entry.scope) === JSON.stringify(scope))
  const whole: PackScope = { kind: 'city' }
  if (has(whole)) return []
  if ((lookup?.contents?.services.length ?? 0) > 0) return [whole]
  return [whole, ...city.rigs.map(({ name }): PackScope => ({ kind: 'rig', rig: name })).filter(scope => !has(scope))]
}

// ── What to ask for ───────────────────────────────────────────────────────────

/**
 * Gas City knows the versions of its own packs. It cannot look up the ones of other makers,
 * so these get the commit that the registry names.
 */
function versionFor(pack: CataloguePack, version: string): Pick<PackWanted, 'version' | 'commit'> {
  const release = pack.releases.find(entry => entry.version === version) ?? pack.releases[0]
  if (!pack.maintained) return { version: `sha:${release.commit}`, commit: release.commit }
  return { version: release === pack.releases[0] ? null : release.version, commit: release.commit }
}

export const addChange = (pack: CataloguePack, scope: PackScope, version: string): Extract<PackChange, { kind: 'add' }> =>
  ({ kind: 'add', name: pack.import_name, source: pack.source, scope, ...versionFor(pack, version) })

/** Without a registry entry, Gas City looks for something newer in the repository of the pack. */
export const updateChange = (used: CityPack, pack: CataloguePack | undefined): PackChange =>
  ({ kind: 'update', name: used.name, source: used.source, scope: used.scope, ...(pack ? versionFor(pack, pack.releases[0].version) : { version: null, commit: null }) })

export const removeChange = ({ name, scope }: CityPack): PackChange => ({ kind: 'remove', name, scope })

/** For a city that BeadSpec+ does not change: the command to copy. */
export function commandArgs(change: Extract<PackChange, { kind: 'add' }>): string[] {
  return ['import', 'add', change.source, '--name', change.name, ...(change.version ? ['--version', change.version] : [])]
}

// ── Words ─────────────────────────────────────────────────────────────────────

const where = (scope: PackScope) => (scope.kind === 'city' ? '' : ` (${scopeText(scope).toLowerCase().replace(/^only .*/, () => scopeText(scope))})`)

/** What happened, for the message afterwards and for the way back. */
export function doneText(change: PackChange): string {
  switch (change.kind) {
    case 'add': return `${change.name} added${where(change.scope)}`
    case 'update': return `${change.name} updated${where(change.scope)}`
    case 'remove': return `${change.name} removed${where(change.scope)}`
    case 'repair': return 'Files of the packs repaired'
    case 'settings': return `${change.title} changed`
  }
}

export const REFUSALS: Record<PackRefusalReason, { title: string; text: string }> = {
  refused: { title: 'Gas City refuses this change', text: 'It was tried in a copy of the settings. The city is as it was.' },
  needs_access: { title: 'The server does not give access to this pack', text: 'The repository is private, or the address is wrong. For a private repository, Gas City needs an access entry. The city is as it was.' },
  invalid: { title: 'The city could not start with this change', text: 'It was tried in a copy of the settings. The city is as it was.' },
  unknown_setting: { title: 'The installed version of Gas City does not have this setting', text: 'It would have no effect, so nothing was saved. The city is as it was.' },
  other_version: {
    title: 'Gas City would take another version',
    text: 'Its own list of versions does not match the one shown here. Without a connection, or some minutes after a new release, it can be older. Try again later.',
  },
  not_tried: { title: 'This change cannot be tried', text: 'The settings of this city read files outside its folder, so they do not work in a copy. BeadSpec+ makes no change that it could not try. Use the command in a terminal.' },
}

// ── What it starts ────────────────────────────────────────────────────────────

/** Packs before and after the change, read by Gas City or from their public repositories. */
export function readBy({ packs, contents }: Pick<PackPreview, 'packs' | 'contents'>, lookups: ReadonlyMap<string, PackLookup>) {
  const all = contents.map(entry => (entry.contents ? entry : lookups.get(packKey(entry)) ?? entry))
  const isOld = (entry: PackLookup) => packs.some(({ source, from_commit }) => source === entry.source && from_commit === entry.commit)
  return { before: all.filter(isOld), after: all.filter(entry => !isOld(entry)) }
}

const runKey = ({ moment, kind, name, command }: PackRun) => [moment, kind, name, command].join('\u0000')

/** What will run without being asked for, and did not before. */
export function startsNew(after: readonly (PackContents | null | undefined)[], before: readonly (PackContents | null | undefined)[]): PackRun[] {
  const known = new Set(before.flatMap(contents => contents?.runs.map(runKey) ?? []))
  return after.flatMap(contents => contents?.runs ?? []).filter(run => isAutomatic(run) && !known.has(runKey(run)))
}

// ── Differences of the files ──────────────────────────────────────────────────

const CONTEXT = 2
/** gc writes the file anew with other indentation, which is no change anyone wants to read. */
const lineKey = (line: string) => line.trim()
const linesOf = (text: string | null) => (text === null || text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/))

export function fileHunks({ before, after }: Pick<PackFileChange, 'before' | 'after'>): DiffHunk[] {
  let [oldLine, newLine] = [0, 0]
  const lines = diffSequence(linesOf(before), linesOf(after), lineKey).map(step => {
    if (step.side !== 'added') oldLine++
    if (step.side !== 'removed') newLine++
    return {
      kind: step.side === 'same' ? 'context' as const : step.side,
      old_line: step.side === 'added' ? null : oldLine, new_line: step.side === 'removed' ? null : newLine,
      text: step.side === 'removed' ? step.before : step.after, cut_chars: 0, no_newline: false,
    }
  })
  const changed = lines.flatMap((line, i) => (line.kind === 'context' || line.text.trim() === '' ? [] : [i]))
  const ranges: [number, number][] = []
  for (const at of changed) {
    const last = ranges[ranges.length - 1]
    const [from, to] = [Math.max(0, at - CONTEXT), Math.min(lines.length, at + CONTEXT + 1)]
    if (last && from <= last[1]) last[1] = to
    else ranges.push([from, to])
  }
  return ranges.map(([from, to]) => {
    const part = lines.slice(from, to)
    const first = (key: 'old_line' | 'new_line') => part.find(line => line[key] !== null)?.[key] ?? 1
    return { old_start: first('old_line'), new_start: first('new_line'), heading: '', lines: part }
  })
}

const comments = (text: string | null) => linesOf(text).map(lineKey).filter(line => line.startsWith('#'))

/** gc drops comments when it writes `pack.toml` or `city.toml`. */
export function losesComments({ before, after }: Pick<PackFileChange, 'before' | 'after'>): boolean {
  const left = new Set(comments(after))
  return comments(before).some(line => !left.has(line))
}
