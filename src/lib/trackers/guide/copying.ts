import type { TrackerKind } from '../../../bindings'
import type { HelpCommand } from '../../help/types'

// The commands were checked against the help of bd 1.4.1, and run against the mock servers of
// scripts/trackers: `bun run test:trackers`.

/** `<bead>` is the id of an issue in Beads. */
export function syncCommands(kind: TrackerKind, name: string): HelpCommand[] {
  const isNumbered = kind === 'github' || kind === 'gitlab'
  const [pull, push] = isNumbered ? ['--pull-only', '--push-only'] : ['--pull', '--push']
  const sync = `bd ${kind} sync`
  return [
    { command: `${sync} ${pull} --dry-run`, does: `Lists what would be copied from ${name} to Beads.`, changes: null },
    { command: `${sync} ${pull}`, does: `Copies from ${name} to Beads.`, changes: 'Adds and updates issues in Beads.' },
    { command: `${sync} ${push} --issues <bead> --dry-run`, does: `Lists what would be copied for one bead.`, changes: null },
    { command: `${sync} ${push} --issues <bead>`, does: `Copies one bead to ${name}. Without \`--issues\`, all beads are copied.`, changes: `Adds and updates issues in ${name}, where others see them.` },
  ]
}

export const COPY_INTRO = 'BeadSpec+ never copies issues. The command-line program `bd` does that, in a terminal in the folder of the project. It has its own settings and reads the token from an environment variable. After a copy, the issues appear in BeadSpec+ with their link.'

/** Reads the token from the keyboard, so that it does not end up in the history of the shell. */
export const enterToken = (variable: string) => `read -rs ${variable} && export ${variable}`

export const copyTokenText = (variable: string) =>
  `\`bd\` reads the token from \`${variable}\`. On Windows, a variable of your account is available in every new terminal. On macOS and Linux, run this command in the terminal in which you use \`bd\`, paste the token and press Enter:`

export const COPY_VARIABLES = 'These variables are also necessary. `bd` sends the token to an address only if a variable confirms it. On macOS and Linux, use `export NAME="value"` in the same terminal. On Windows, add them to the variables of your account.'

export const COPY_CAUTIONS = [
  'Copying from the tracker replaces the metadata of a linked bead, including its Gas City route, and removes labels that the tracker does not have.',
  'Without a direction, `sync` copies both ways. If both sides changed, the newer version wins and the other edit is lost.',
]

export const PUSH_REPORT = 'A refused copy to the tracker ends without an error code. Read the warnings in the output.'
