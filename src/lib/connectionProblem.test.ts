import { describe, expect, it } from 'vitest'
import { connectionProblem } from './connectionProblem'

describe('connectionProblem', () => {
  // The messages are those of connect_project in src-tauri.
  it.each([
    ['server_not_running:3307', /database is not running/, { command: 'bd dolt start' }],
    ['port_not_configured', /database is not running/, { command: 'bd dolt start' }],
    ['connection_failed:refused', /database is not answering/, {}],
    ['Beads HTTP server did not become ready within 30 seconds', /database is not answering/, {}],
    ['Beads server exited during startup: lock held', /database is not answering/, {}],
    ['Invalid project path: No such file or directory (os error 2)', /folder.*was not found/, {}],
    ['Project path is not a directory: /srv/harbor', /folder.*was not found/, {}],
    ['bd CLI not found — install Beads 1.3 or newer', /bd.*is missing/, { tools: true }],
    ['BeadSpec requires Beads 1.3 or newer; found bd version 1.1.0', /too old/, { tools: true }],
    ['No supported workspace found in this folder (expected .beads/, openspec/).', /nothing in this folder/, {}],
    ['SSH to build-box failed: timed out', /other computer/, {}],
    ["WSL distribution 'Ubuntu' was not found", /WSL/, {}],
  ])('explains %s', (error, reason, next) => {
    const problem = connectionProblem(error)
    expect(problem.reason).toMatch(reason)
    expect({ command: problem.command, tools: problem.tools }).toEqual({ command: undefined, tools: undefined, ...next })
  })

  it('makes no guess about a message it does not know', () => {
    expect(connectionProblem('surprise').reason).toBe('BeadSpec could not connect to this project.')
  })
})
