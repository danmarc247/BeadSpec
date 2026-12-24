# Proposal

## Why

Interrupted writes, early edits and simultaneous desktop processes can discard settings, project connections and layouts. A truncated file currently disappears without warning.

## What Changes

- Write complete store files atomically and preserve damaged files with a visible recovery path.
- Merge edits made during startup with the settings on disk.
- Reopen the current user's window on a second launch.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-settings` protects the desktop stores during startup and saves.

## Impact

Affects desktop initialization, the Tauri store plugin, SettingsProvider and pane width persistence. Existing application command signatures, store formats, browser demo and MCP entry point stay unchanged.
