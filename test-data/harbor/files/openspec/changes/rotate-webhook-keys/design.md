## Context

Every partner signs its requests with one shared key.

## Goals / Non-Goals

**Goals:** rotate a key without rejected requests.

**Non-Goals:** a key per endpoint.

## Decisions

### Keep the previous key for 24 hours

Partners deploy once a day, so 24 hours covers one release.

## Risks / Trade-offs

- A leaked key stays valid for up to 24 hours. Staff can end the period early.
