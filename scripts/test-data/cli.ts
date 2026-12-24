import { createTestData, stopServer } from './create.ts'
import { OPTIONS_HELP, readOptions } from './options.ts'
import { runCli } from './tools.ts'

await runCli(() => {
  const options = readOptions()
  if (!options) {
    return console.log(`Usage: bun run test-data [folder] [options]

Creates a disposable project with real Beads issues and OpenSpec files.
Without a folder it uses a new temporary one.
${OPTIONS_HELP}`)
  }
  const { folder, project } = createTestData(options)
  stopServer(folder)
  console.log(`Created a test project:\n\n  ${project}\n\nOpen this folder in BeadSpec+. To remove everything, delete ${folder}`)
})
