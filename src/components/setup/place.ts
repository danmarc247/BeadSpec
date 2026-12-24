import { parseWslPath } from '../../lib/projectPath'
import { folderOf, hostOf } from '../gas-city/shared/commands'

export interface Place {
  kind: 'local' | 'wsl' | 'ssh'
  /** To follow "in a terminal". */
  where: string
  /** The project folder as a command there has to name it. */
  folder: string
}

/** Where the commands for a project have to run: its tools are where the project is. */
export function placeOf(project: string): Place {
  const wsl = parseWslPath(project)
  if (wsl) return { kind: 'wsl', where: `inside WSL (${wsl.distro})`, folder: wsl.linuxPath }
  const host = hostOf(project)
  if (host) return { kind: 'ssh', where: `on ${host}`, folder: folderOf(project) }
  return { kind: 'local', where: 'on this computer', folder: project }
}
