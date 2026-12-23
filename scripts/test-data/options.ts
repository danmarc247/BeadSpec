import { parseArgs } from 'node:util'
import type { TestDataOptions } from './create.ts'
import { UserError } from './tools.ts'

export const OPTIONS_HELP = `
  --issues <n>   Add n generated issues
  --changes <n>  Add n generated OpenSpec changes
  --server       Use a Dolt server instead of the embedded database
  --force        Replace a folder that this command created earlier
`

/** Reads the options from the command line, or returns null if the user asks for help. */
export function readOptions(args = process.argv.slice(2)): TestDataOptions | null {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      issues: { type: 'string', default: '0' },
      changes: { type: 'string', default: '0' },
      server: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help) return null
  if (positionals.length > 1) throw new UserError('Give only one folder. Use --help to see the options.')
  const count = (name: 'issues' | 'changes') => {
    if (!/^\d{1,6}$/.test(values[name])) throw new UserError(`--${name} needs a whole number up to 999999.`)
    return Number(values[name])
  }
  return {
    folder: positionals[0],
    issues: count('issues'),
    changes: count('changes'),
    backend: values.server ? 'server' : 'embedded',
    force: values.force,
  }
}
