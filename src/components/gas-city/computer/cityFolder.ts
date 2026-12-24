import { commands, unwrap } from '../../../ipc'
import { errorMessage } from '../../../lib/errorMessage'
import { folderOf, hostOf } from '../shared/commands'

/** What is wrong with a folder for a city, or null. gc gets it as it is, without a shell that could complete it. */
export function folderProblem(folder: string): string | null {
  if (!folder.trim()) return 'Enter a folder.'
  if (!/^(\/|[A-Za-z]:[\\/])/.test(folder.trim())) return 'Enter the complete path of the folder, such as /home/you/my-city.'
  return null
}

/** The address of a folder on the computer of a project. */
export function addressOf(folder: string, project: string | null): string {
  const path = folder.trim().replace(/(.)[\\/]+$/, '$1')
  if (!project || hostOf(project) === null) return path
  return project.slice(0, project.length - folderOf(project).length) + path
}

/** Opens the folder window of this computer. */
export async function browseForCity(folder: string): Promise<{ folder: string | null; problem: string | null }> {
  try {
    return { folder: await unwrap(commands.pickFolder(folderProblem(folder) ? null : folder.trim())), problem: null }
  } catch (error) {
    return { folder: null, problem: `The folder window did not open. Enter the path instead. (${errorMessage(error)})` }
  }
}
