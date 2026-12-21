## Context

Beads 1.4 introduces workspace HTTP attachments. Gas City can adopt such
workspaces as rigs. OpenSpec 2 installs agent skills at project scope and
reports validation findings as structured JSON.

## Decisions

- Use the backend reported by `bd context`. For an HTTP attachment, delegate
  route discovery and credentials to the native client. Keep owned loopback
  servers for eligible Dolt workspaces.
- Let Beads resolve shared worktree storage. Keep the selected checkout as
  the root for reading and watching its OpenSpec artifacts.
- Use the installed OpenSpec executable for validation. For desktop imports,
  use Beads' built-in epic and parent support with task-number matching on
  retry. The agent workflow can still import a graph with explicit dependencies.
