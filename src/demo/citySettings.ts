import type { CityEdit, CityPatch, CitySetting, CitySettings, PackFileChange, SettingKind, SettingValue } from '../bindings'

type Values = Omit<CitySettings, 'info' | 'undo'>

const setting = (key: string, kind: SettingKind, label: string, part: Partial<CitySetting> = {}): CitySetting =>
  ({ key, kind, label, help: '', choices: [], preset: null, value: null, file: null, ...part })
const choices = (entries: Record<string, string>) => Object.entries(entries).map(([value, label]) => ({ value, label }))

const AGENT = [
  setting('suspended', 'switch', 'Paused', { help: 'A paused agent gets no work.' }),
  setting('provider', 'text', 'Provider', { help: 'The coding tool of the agent.' }),
  setting('idle_timeout', 'duration', 'End after no activity'),
  setting('max_active_sessions', 'number', 'Most sessions', { help: '-1 for no limit.' }),
  setting('args', 'list', 'Arguments of the provider', { help: 'One per line.' }),
  setting('env', 'names', 'Environment variables', { help: 'Values can be secrets. BeadSpec+ shows only the names. Set values in the file.' }),
]
const RIG = [setting('suspended', 'switch', 'Paused', { help: 'Agents of a paused rig get no work.' }), setting('default_branch', 'text', 'Main branch')]
const filled = (settings: CitySetting[], values: Record<string, string>) => settings.map(entry => ({ ...entry, value: values[entry.key] ?? null }))

/** The settings of the invented city, with a small part of the fields of the app. */
export function demoSettings(): Values {
  return {
    check: { ok: true, problems: [], warnings: [] },
    files: ['/home/demo/port-city/city.toml', '/home/demo/port-city/pack.toml'],
    groups: [
      { id: 'runtime', settings: [
        setting('session.provider', 'program', 'Runtime', { help: 'Where the sessions of the agents run.', choices: choices({ '': 'tmux on this computer', subprocess: 'Processes without a terminal', acp: 'Agent Client Protocol', k8s: 'Kubernetes' }) }),
        setting('session.startup_timeout', 'duration', 'Time to start an agent', { help: 'Afterwards the start counts as failed.', preset: '60s', value: '90s', file: 'city.toml' }),
        setting('session.nudge_ready_timeout', 'duration', 'Wait before a nudge', { help: 'How long Gas City waits for the agent to be ready.', preset: '10s' }),
        setting('session.k8s.namespace', 'text', 'Kubernetes: namespace', { preset: 'gc' }),
      ] },
      { id: 'events', settings: [
        setting('events.provider', 'program', 'Event log', { help: 'Where the city writes its events.', choices: choices({ '': 'File .gc/events.jsonl' }) }),
        setting('events.rotation.enabled', 'switch', 'Start a new file when it is large', { preset: 'true' }),
        setting('events.rotation.max_size_bytes', 'number', 'Largest file, in bytes', { preset: '268435456' }),
        setting('events.mirror.path', 'text', 'Copy of the event log', { help: 'Full path of a second file outside .gc. Gas City 1.5.3 does not have this setting.' }),
      ] },
      { id: 'beads', settings: [
        setting('beads.provider', 'program', 'Store of the beads', { help: 'Existing beads are not moved.', choices: choices({ '': 'bd (preset)', file: 'Files without bd' }) }),
        setting('beads.backend', 'choice', 'Database of bd', { help: 'Existing beads are not moved.', choices: choices({ '': 'Dolt (preset)', doltlite: 'DoltLite, without a server' }) }),
      ] },
    ],
    storage: { classes: [], stores: [], file: null },
    patches: [{ place: { file: 'city.toml', kind: 'agent', at: 0, name: 'polecat', rig: 'harbor' }, settings: filled(AGENT, { idle_timeout: '2h', env: 'HARBOR_TOKEN' }), others: [] }],
    offers: [
      { kind: 'agent', settings: AGENT, targets: [{ name: 'mayor', rig: null }, { name: 'polecat', rig: 'harbor' }, { name: 'polecat', rig: '*' }] },
      { kind: 'rig', settings: RIG, targets: [{ name: 'harbor', rig: null }] },
      { kind: 'provider', settings: [], targets: [] }, { kind: 'named_session', settings: [], targets: [] }, { kind: 'github_monitor', settings: [], targets: [] },
    ],
    origins: [
      { kind: 'city', name: 'workspace', from: 'city.toml', values: [{ key: 'provider', value: 'claude', from: 'city.toml', patched: false }] },
      { kind: 'agent', name: 'mayor', from: 'pack.toml', values: [{ key: 'provider', value: 'claude', from: 'pack.toml', patched: false }] },
      { kind: 'agent', name: 'harbor/polecat', from: 'gastown', values: [
        { key: 'scope', value: 'rig', from: 'gastown', patched: false }, { key: 'idle_timeout', value: '2h', from: 'city.toml', patched: true }, { key: 'env.HARBOR_TOKEN', value: null, from: 'city.toml', patched: true },
      ] },
      { kind: 'rig', name: 'harbor', from: 'city.toml', values: [] },
    ],
  }
}

function written(settings: CitySetting[], values: SettingValue[], file: string | null): CitySetting[] {
  return settings.map(entry => {
    const removed = values.flatMap(({ key }) => (key.startsWith(`${entry.key}.`) && entry.kind === 'names' ? [key.slice(entry.key.length + 1)] : []))
    if (removed.length > 0) return { ...entry, value: entry.value!.split('\n').filter(name => !removed.includes(name)).join('\n') || null }
    const found = values.find(({ key }) => key === entry.key)
    return found ? { ...entry, value: found.value, file: found.value === null ? null : file } : entry
  })
}

/** What the files of the city say after these edits. */
export const editedSettings = (settings: Values, edits: CityEdit[]): Values => edits.reduce((now, edit) => {
  switch (edit.kind) {
    case 'values': return { ...now, groups: now.groups.map(group => ({ ...group, settings: written(group.settings, edit.values, 'city.toml') })) }
    case 'storage': return {
      ...now, storage: edit.path === null ? { classes: [], stores: [], file: null } : {
        classes: [{ name: 'work', store: 'work' }, ...['graph', 'sessions', 'messaging', 'orders', 'nudges'].map(name => ({ name, store: 'infra' }))],
        stores: [{ name: 'infra', provider: 'sqlite-beads', path: edit.path || '.gc/store' }], file: 'city.toml',
      },
    }
    case 'patch': {
      const { at, kind } = edit.place
      const fresh: CityPatch = { place: { ...edit.place, at: now.patches.length }, settings: now.offers.find(offer => offer.kind === kind)!.settings, others: [] }
      const all = at === null ? [...now.patches, fresh] : now.patches
      return { ...now, patches: all.map(patch => (patch.place.at === (at ?? fresh.place.at) ? { ...patch, settings: written(patch.settings, edit.values, null) } : patch)) }
    }
    case 'remove_patch': return { ...now, patches: now.patches.filter(patch => patch.place.at !== edit.place.at) }
  }
}, settings)

const line = ({ key, kind, value }: CitySetting) => `${key} = ${['number', 'switch'].includes(kind) ? value : JSON.stringify(value)}`

function text({ groups, storage, patches }: Values): string {
  const set = groups.flatMap(({ settings }) => settings).filter(({ value }) => value !== null)
  return [
    '[workspace]', 'provider = "claude"', '', ...set.map(line),
    ...storage.classes.map(({ name, store }) => `storage.classes.${name} = "${store}"`), ...storage.stores.map(({ name, path }) => `storage.bindings.${name}.path = "${path}"`),
    ...patches.flatMap(({ place, settings }) => ['', `[[patches.${place.kind}]]`, `name = "${place.name}"`, ...(place.rig ? [`rig = "${place.rig}"`] : []), ...settings.filter(({ value }) => value !== null).map(line)]), '',
  ].join('\n')
}

export function settingsFiles(before: Values, after: Values): PackFileChange[] {
  const [old, now] = [text(before), text(after)]
  return old === now ? [] : [{ name: 'city.toml', before: old, after: now }]
}
