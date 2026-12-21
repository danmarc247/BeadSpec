## Why

Gas City can attach Beads workspaces to an HTTP project starting with Beads 1.4. The desktop currently treats such workspaces as candidates for a local server. OpenSpec validation also depends on a Ruflo wrapper instead of the installed OpenSpec CLI.

## What Changes

- Recognize HTTP-attached Beads workspaces, including Gas City rigs, and use the native Beads client for them.
- Use Git common-directory discovery for Beads worktrees.
- Validate changes with OpenSpec directly and refresh the project-managed agent skills.
- Document and test against Gas City 1.5.3, Beads 1.4.1, and OpenSpec 2.4.2.

## Capabilities

### New Capabilities

- `tool-compatibility`: supported Beads workspace modes and OpenSpec validation.

### Modified Capabilities

None.

## Impact

Updates the desktop Beads connection and OpenSpec validation and import implementations, repository workflow scripts, and setup instructions.
