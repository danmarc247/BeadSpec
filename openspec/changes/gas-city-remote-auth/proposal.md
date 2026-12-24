## Why
Saved remote cities may require transport credentials or per-request grants. Gas City 1.5.3 rejects remote status and suspension in its CLI.

## What Changes
Support the Gas City credential and city-write grant contracts for saved HTTPS contexts with an explicit confirmation step.

## Capabilities
### New Capabilities
- `gas-city-remote-auth` gives operators confirmed access to authenticated remote cities.

## Impact
Remote cities tab and native HTTPS client. No new dependencies.
