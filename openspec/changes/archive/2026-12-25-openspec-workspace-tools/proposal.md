# Proposal

## Why

OpenSpec projects can share planning roots and customize workflows. Users cannot currently inspect them without leaving the app.

## What Changes

Add project-scoped reports for OpenSpec 2.4 and a command guide for setup and administration plus agent handoffs for change planning and verification. Offer confirmed local setup, updates, schema, preset, store registration, workset and profile operations. Leave interactive prompts under the user’s control.

## Capabilities

### New Capabilities
- `openspec-workspace-tools` lets users inspect OpenSpec relationships and workflows.

### Modified Capabilities

None.

## Impact

OpenSpecView opens a tools dialog backed by the internal inspect_open_spec and manage_open_spec Tauri commands and the existing OpenSpec managed process runner. No new dependency or public integration API.
