## Why

The current database version stops getting security fixes next year.

## What Changes

- Upgrade the database to Postgres 18
- Replace one extension that has no build for the new version

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `data-layer`: State the supported database version

## Impact

All environments. Reservations are read-only for about ten minutes during the switch.
