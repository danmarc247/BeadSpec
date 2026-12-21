## Context

The app already routes all core Beads commands through a workspace data source. OpenSpec artifact operations currently use the desktop filesystem.

## Decisions

- Keep SSH project addresses in the existing project string field. Invoke OpenSSH as a child process with a timeout, batch authentication, and strict host-key checking.
- Run fixed commands with separately quoted arguments on the remote host. Use the remote Beads CLI to honor the selected rig's backend and command policies.
- Use Gas City's rig list for discovery. The selected rig's path determines the workspace.
- Read OpenSpec Markdown on demand and invoke the remote OpenSpec CLI. Keep remote artifacts read-only in the desktop and use the existing clipboard and internal views. Reuse periodic Beads refresh for remote projects.
