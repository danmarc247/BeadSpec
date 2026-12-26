# Proposal

## Why

WSL users still leave the browser to create or triage a Bead. The browser advertises unavailable tools and the large-project benchmark shows double-digit seconds for cold reads.

## What Changes

Enable issue creation and single-issue triage for existing editor grants. Show usable browser views, make advanced tools discoverable when supported and check upgrades against a real health response. Measure and reduce redundant embedded reads. Exercise real service workflows and child process privacy.

## Capabilities

### New Capabilities
- `browser-workspace` covers navigation, issue lifecycle and project access.
- `managed-upgrades` covers health, concurrency and recovery.
- `embedded-read-cost` covers correct interactive reads on large workspaces.

### Modified Capabilities

None.

## Impact

Affects the HTTP dispatcher, WebCompanion, issue forms, useViews, the embedded Beads client, Linux installer and CI. Reuse typed desktop commands. No new Tauri signatures, shell execution from the browser, credential administration or implicit write grants.
