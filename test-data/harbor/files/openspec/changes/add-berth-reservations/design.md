## Context

The berth table has no notion of time.

## Goals / Non-Goals

**Goals:** no double bookings, even when two clerks work at the same time.

**Non-Goals:** online payment.

## Decisions

### Use an exclusion constraint

The database is the only place that sees every write. A check in the request handler can miss a reservation that another request is saving.

## Risks / Trade-offs

- The constraint needs the `btree_gist` extension, which the hosting provider must allow.
