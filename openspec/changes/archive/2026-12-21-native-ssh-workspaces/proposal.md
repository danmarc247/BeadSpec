## Why

BeadSpec currently opens local checkouts. Remote users need a local clone, a mounted filesystem, or a separately managed tunnel to work with a remote rig.

## What Changes

- Open a remote Beads checkout using an SSH destination and absolute path.
- Discover Beads-backed rigs from a remote Gas City directory and connect to a selected rig.
- Browse OpenSpec artifacts, validate changes, and import tasks within the remote checkout.
- Use the installed OpenSSH client, its configuration, and already trusted hosts.

## Capabilities

### New Capabilities

- `ssh-workspaces`: connect to a checkout or discover a Gas City rig over SSH.

### Modified Capabilities

None.

## Impact

Updates the project switcher, internal Tauri project commands, Beads command transport, and OpenSpec artifact commands. City lifecycle management and editing remote files in an external editor are outside the scope of opening a project.
