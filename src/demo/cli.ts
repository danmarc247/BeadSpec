import type { CliCatalogue, CliProgram, CliRequest_Deserialize } from '../bindings'
import { fail, type CommandHandlers } from './ipc'

type CliHandlers = Pick<CommandHandlers, 'listCliCommands' | 'previewCliCommand' | 'runCliCommand' | 'openCliInTerminal' | 'cancelCliCommand' | 'readCliHelp'>

const LISTS: Record<CliProgram, () => Promise<CliCatalogue>> = {
  gc: async () => (await import('../../src-tauri/src/cli/gc.json')).default as CliCatalogue,
  openspec: async () => (await import('../../src-tauri/src/cli/openspec.json')).default as CliCatalogue,
}

/** The real lists. Nothing runs in the sample, but every question is shown as in the app. */
export function createCliHandlers(folder: string): CliHandlers {
  let count = 0
  const find = async (request: CliRequest_Deserialize) => {
    const list = await LISTS[request.program]()
    return list.commands.find(command => command.path.join(' ') === request.command.join(' ')) ?? fail('BeadSpec+ does not know this command')
  }
  return {
    listCliCommands: program => LISTS[program](),
    previewCliCommand: async request => {
      const command = await find(request)
      const order = ['read', 'change', 'cost', 'publish', 'destructive'] as const
      const risks = request.flags.map(given => command.flags.find(flag => flag.name === given.name)?.risk ?? command.risk)
      const risk = [command.risk, ...risks].sort((a, b) => order.indexOf(b) - order.indexOf(a))[0]
      const flags = request.flags.flatMap(({ name, values }) => (values.length ? values.map(value => `--${name}=${value}`) : [`--${name}`]))
      return {
        command: [request.program, ...request.command, ...flags, ...request.args.flat()].join(' '),
        folder: request.city_path ?? request.project_path ?? folder, host: null, risk, mode: command.mode, asks: risk !== 'read', notes: [], token: String(++count),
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
