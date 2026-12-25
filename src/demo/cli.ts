import type { CliCatalogue, CliCommand, CliProgram, CliRequest_Deserialize } from '../bindings'
import { fail, type CommandHandlers } from './ipc'

type CliHandlers = Pick<CommandHandlers, 'listCliCommands' | 'listPackCommands' | 'previewCliCommand' | 'runCliCommand' | 'openCliInTerminal' | 'cancelCliCommand' | 'readCliHelp'>

const LISTS: Record<CliProgram, () => Promise<CliCatalogue>> = {
  gc: async () => (await import('../../src-tauri/src/cli/gc.json')).default as CliCatalogue,
  openspec: async () => (await import('../../src-tauri/src/cli/openspec.json')).default as CliCatalogue,
  bd: async () => (await import('../../src-tauri/src/cli/bd.json')).default as CliCatalogue,
  gitnexus: async () => (await import('../../src-tauri/src/cli/gitnexus.json')).default as CliCatalogue,
  ruflo: async () => (await import('../../src-tauri/src/cli/ruflo.json')).default as CliCatalogue,
  cass: async () => (await import('../../src-tauri/src/cli/cass.json')).default as CliCatalogue,
}

/** What the pack of the Dolt server adds to every usual city: name, description and whether it only reads. */
const DOLT: [string, string, boolean][] = [
  ['cleanup', 'Find and remove orphaned Dolt databases', false],
  ['health', 'Check Dolt data-plane health', true],
  ['list', 'List Dolt databases', true],
  ['pull', 'Pull databases from configured remotes', false],
  ['restart', 'Stop and start the Dolt server (force restart when start would no-op)', false],
  ['rollback', 'List or restore from migration backups', false],
  ['status', 'Check if the Dolt server is running', true],
  ['sync', 'Push databases to configured remotes', false],
]
const PACK_COMMANDS = DOLT.map(([name, title, reads]): CliCommand => ({
  path: ['dolt', name], group: 'Pack “dolt”', title, description: title, usage: `gc dolt ${name} [arguments]`, examples: [], risk: reads ? 'read' : 'destructive', mode: 'run', why: '',
  scope: 'pack', json: false, passthrough: true, files_only: false, view: null, needs: [], args: [{ name: 'arguments', required: false, many: true }], flags: [], secret_flags: [],
  note: reads ? null : 'This runs a script of the pack “dolt”. BeadSpec+ has no information about what the script changes.',
}))

/** The real lists. Nothing runs in the sample, but every question is shown as in the app. */
export function createCliHandlers(folder: string): CliHandlers {
  let count = 0
  const find = async (request: CliRequest_Deserialize) => {
    const list = await LISTS[request.program]()
    return [...list.commands, ...PACK_COMMANDS].find(command => command.path.join(' ') === request.command.join(' ')) ?? fail('BeadSpec+ does not know this command')
  }
  return {
    listCliCommands: program => LISTS[program](),
    listPackCommands: () => PACK_COMMANDS,
    previewCliCommand: async request => {
      const command = await find(request)
      const order = ['read', 'change', 'cost', 'publish', 'destructive'] as const
      const level = (given: string | null) => order.findIndex(known => known === given)
      const base = level(command.risk)
      const levels = request.flags.flatMap(given => command.flags.find(flag => flag.name === given.name)?.risk ?? []).map(level)
      const mode = request.flags.reduce((now, given) => command.flags.find(flag => flag.name === given.name)?.mode ?? now, command.mode)
      const risk = order[Math.max(Math.min(base, ...levels), ...levels.filter(found => found > base))]
      const flags = request.flags.flatMap(({ name, values }) => (values.length ? values.map(value => `--${name}=${value}`) : [`--${name}`]))
      return {
        command: [request.program, ...request.command, ...flags, ...request.args.flat()].join(' '),
        folder: request.city_path ?? request.project_path ?? folder, host: null, risk, mode: request.terminal && mode === 'run' ? 'terminal' : mode, asks: risk !== 'read' || request.terminal === true, notes: command.note ? [command.note] : [], token: String(++count),
      }
    },
    runCliCommand: () => fail('Nothing runs in the sample project. Open your own project to use this.'),
    openCliInTerminal: () => fail('Nothing runs in the sample project. Open your own project to use this.'),
    cancelCliCommand: () => false,
    readCliHelp: async (program, path) => {
      const list = await LISTS[program]()
      return { version: list.version, help: list.commands.find(command => command.path.join(' ') === path.join(' '))?.description ?? '' }
    },
  }
}
