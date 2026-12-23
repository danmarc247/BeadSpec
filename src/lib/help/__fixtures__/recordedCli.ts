import { readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Recorded { version: string; options: Record<string, string[]> }

/** Commands and options of the real tools. scripts/help/record-cli.mjs writes the file. */
export const recordedCli = JSON.parse(readFileSync(join(process.cwd(), 'src/lib/help/__fixtures__/cli.json'), 'utf8')) as Record<string, Recorded>

/** Why a command line does not fit the recorded `--help`, or null. */
export function problemWith(line: string): string | null {
  const [tool, ...rest] = line.split(/\s+/)
  const { options } = recordedCli[tool]
  const words = rest.filter(part => /^[a-z][\w-]*$/.test(part))
  const command = [words.slice(0, 2).join(' '), words[0]].find(name => name in options)
  if (!command) return `${line}: "${tool} ${words.slice(0, 2).join(' ')}" is not recorded`
  const unknown = rest.filter(part => part.startsWith('--')).filter(flag => !options[command].includes(flag))
  return unknown.length ? `${line}: no option ${unknown.join(', ')}` : null
}

/** Command lines in backticks in a text. */
export const commandsIn = (text: string) => [...text.matchAll(/`((?:bd|openspec|gc|gitnexus) [^`]+)`/g)].map(match => match[1])
