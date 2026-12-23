export interface ConnectionProblem {
  /** What is wrong, in one or two plain sentences. */
  reason: string
  /** To run in the project's folder before the next try. */
  command?: string
  /** The page with the installed tools can solve this. */
  tools?: boolean
}

const PROBLEMS: ReadonlyArray<[RegExp, ConnectionProblem]> = [
  [/^(server_not_running|port_not_configured)/, { reason: 'The project’s database is not running.', command: 'bd dolt start' }],
  [/bd CLI not found|^Cannot start bd/, { reason: 'The program bd is missing. BeadSpec needs it to read the issues of this project.', tools: true }],
  [/requires Beads/, { reason: 'The installed version of Beads is too old for BeadSpec.', tools: true }],
  [/^Invalid project (path|directory)|is not a directory/, { reason: 'The folder of this project was not found. It may have a new name or place, or its drive is not connected.' }],
  [/^No supported workspace/, { reason: 'There is nothing in this folder that BeadSpec can show: no issues, plans, city or Git repository.' }],
  [/\bSSH\b/i, { reason: 'The other computer could not be reached, or it refused the connection.' }],
  [/\bWSL\b/i, { reason: 'The Linux system in WSL could not be reached.' }],
  [/^connection_failed|^Beads (HTTP )?server|^Cannot start Beads HTTP server/, { reason: 'The project’s database is not answering.' }],
]

/** What the message of a failed `connect_project` means for the person who reads it. */
export function connectionProblem(error: string): ConnectionProblem {
  return PROBLEMS.find(([pattern]) => pattern.test(error))?.[1] ?? { reason: 'BeadSpec could not connect to this project.' }
}
