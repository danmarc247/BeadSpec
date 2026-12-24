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
    ['BeadSpec+ requires Beads 1.3 or newer; found bd version 1.1.0', /too old/, { tools: true }],
    ['No supported workspace found in this folder (expected .beads/, openspec/).', /nothing in this folder/, {}],
    ['SSH to build-box failed: timed out', /other computer/, {}],
    ["WSL distribution 'Ubuntu' was not found", /WSL/, {}],
  ])('explains %s', (error, reason, next) => {
    const problem = connectionProblem(error)
    expect(problem.reason).toMatch(reason)
    expect({ command: problem.command, tools: problem.tools }).toEqual({ command: undefined, tools: undefined, ...next })
  })

  // What bd 1.4.2 answers in a project joined with `bd connect`: src-tauri/tests/shared_server.rs.
  it.each([
    ['http://127.0.0.1:36835', '127.0.0.1:36835'],
    ['http://beads.example.com', 'beads.example.com:80'],
    ['https://beads.example.com', 'beads.example.com:443'],
    ['https://[::1]:8443', '[::1]:8443'],
  ])('shows where the token for the shared server at %s belongs', (url, section) => {
    const error = `bd command failed: Error: load custom statuses: getContext: bd serve at ${url} answered 401 unauthenticated: missing or invalid bearer token`
    const { reason, command, step } = connectionProblem(error)
    expect(reason).toBe('The shared Beads server of this project did not accept the token, or no token is saved for it.')
    expect(command).toBe(`[${section}]\npassword = YOUR_TOKEN`)
    expect(step?.text).toContain('~/.config/beads/credentials')
  })

  it.each([
    ['load custom statuses: cannot reach bd serve at http://127.0.0.1:1: getContext: TCP connection to 127.0.0.1:1 refused', /shared Beads server.*could not be reached/],
    ['bd serve at http://127.0.0.1:36835 owns project "b1e5", but this workspace expects "other" (that server serves database "T")', /another project/],
    ['getContext: authorizing the request to bd serve at http://192.0.2.1:36835: refusing to send a credential to http://192.0.2.1:36835 over plain http', /not encrypted/],
    ['authorizing the request to bd serve at http://127.0.0.1:1: credential source BEADS_HTTP_TOKEN: an unscoped token would be used for whatever server', /BEADS_HTTP_TOKEN/],
  ])('explains the shared server: %s', (error, reason) => {
    expect(connectionProblem(`bd command failed: Error: ${error}`).reason).toMatch(reason)
  })

  it('makes no guess about a message it does not know', () => {
    expect(connectionProblem('surprise').reason).toBe('BeadSpec+ could not connect to this project.')
  })
})
