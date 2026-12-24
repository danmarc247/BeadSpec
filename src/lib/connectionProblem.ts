export interface ConnectionProblem {
  /** What is wrong, in one or two plain sentences. */
  reason: string
  /** To run in the project's folder before the next try. */
  command?: string
  /** What to do with `command`. Without it, the command starts the database. */
  step?: { title: string; text: string }
  /** The page with the installed tools can solve this. */
  tools?: boolean
}

const PROBLEMS: ReadonlyArray<[RegExp, ConnectionProblem]> = [
  [/^(server_not_running|port_not_configured)/, { reason: 'The project’s database is not running.', command: 'bd dolt start' }],
  [/bd CLI not found|^Cannot start bd/, { reason: 'The program bd is missing. BeadSpec+ needs it to read the issues of this project.', tools: true }],
  [/requires Beads/, { reason: 'The installed version of Beads is too old for BeadSpec+.', tools: true }],
  [/^Invalid project (path|directory)|is not a directory/, { reason: 'The folder of this project was not found. It may have a new name or place, or its drive is not connected.' }],
  [/^No supported workspace/, { reason: 'There is nothing in this folder that BeadSpec+ can show: no issues, plans, city or Git repository.' }],
  [/cannot reach bd serve at/, { reason: 'The shared Beads server of this project could not be reached. It may be stopped, or this computer has no connection to it.' }],
  [/bd serve at \S+ owns project/, { reason: 'The shared Beads server now has another project at this address. Ask for the right address, then join again with bd connect.' }],
  [/refusing to send a credential/, { reason: 'The connection to the shared Beads server is not encrypted, so Beads does not send the token. Use an address that starts with https://.' }],
  [/credential source BEADS_HTTP_TOKEN/, { reason: 'The variable BEADS_HTTP_TOKEN does not have the form that Beads needs, which is host:port=token.' }],
  [/\bSSH\b/i, { reason: 'The other computer could not be reached, or it refused the connection.' }],
  [/\bWSL\b/i, { reason: 'The Linux system in WSL could not be reached.' }],
  [/^connection_failed|^Beads (HTTP )?server|^Cannot start Beads HTTP server/, { reason: 'The project’s database is not answering.' }],
]

/** bd names the server. Its credentials file has a section for each one, with the port. */
function refusedToken(error: string): ConnectionProblem | undefined {
  const [, scheme, host, port] = /bd serve at (https?):\/\/(\[[^\]\s]+\]|[^\s:/]+)(?::(\d+))?\S* answered 401/.exec(error) ?? []
  return host === undefined ? undefined : {
    reason: 'The shared Beads server of this project did not accept the token, or no token is saved for it.',
    command: `[${host}:${port ?? (scheme === 'https' ? 443 : 80)}]\npassword = YOUR_TOKEN`,
    step: { title: 'Save the token', text: 'Add these lines to the file ~/.config/beads/credentials, with your own token, then try again' },
  }
}

/** What the message of a failed `connect_project` means for the person who reads it. */
export function connectionProblem(error: string): ConnectionProblem {
  return refusedToken(error) ?? PROBLEMS.find(([pattern]) => pattern.test(error))?.[1] ?? { reason: 'BeadSpec+ could not connect to this project.' }
}
