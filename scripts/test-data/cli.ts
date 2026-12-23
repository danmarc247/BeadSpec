import { parseArgs } from 'node:util'
import { createTestData, stopServer } from './create.ts'
import { UserError, runCli } from './tools.ts'

const HELP = `Usage: bun run test-data [folder] [options]

Creates a disposable project with real Beads issues and OpenSpec files.
Without a folder it uses a new temporary one.

  --issues <n>   Add n generated issues
  --changes <n>  Add n generated OpenSpec changes
  --server       Use a Dolt server instead of the embedded database
  --force        Replace a folder that this command created earlier
`

await runCli(() => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      issues: { type: 'string', default: '0' },
      changes: { type: 'string', default: '0' },
      server: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })
  if (values.help) return console.log(HELP)
  if (positionals.length > 1) throw new UserError(`Only one folder is possible.\n\n${HELP}`)
  const count = (name: 'issues' | 'changes') => {
    if (!/^\d{1,6}$/.test(values[name])) throw new UserError(`--${name} needs a whole number up to 999999.`)
    return Number(values[name])
  }

  const { folder, project } = createTestData({
    folder: positionals[0],
    issues: count('issues'),
    changes: count('changes'),
    backend: values.server ? 'server' : 'embedded',
    force: values.force,
  })
  stopServer(folder)
  console.log(`Created a test project:\n\n  ${project}\n\nOpen this folder in BeadSpec. To remove everything, delete ${folder}`)
})
