## Why

Changing the webhook signing key takes the partner feeds offline for several minutes. The key has therefore not changed in two years.

## What Changes

- Accept two signing keys during a rotation
- Show which key signed a request

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `webhooks`: Accept the previous key for a limited time

## Impact

The webhook verifier and the partner settings page.
