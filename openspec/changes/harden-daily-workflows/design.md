# Design

## Context

The browser uses a bearer token and a constrained dispatcher. Desktop permissions depend on local state. Discovery is useful for reading but cannot grant write authority.

## Goals / Non-Goals

Preserve bookmarks and project data through upgrades. Make common actions reachable without advanced configuration. Exclude arbitrary remote commands and automatic grants to newly discovered projects.

## Decisions

- Join the aborted server task before reporting shutdown. Verify termination without transmitting credentials after stop.
- Require explicit operator grants for canonical project paths and separate write credentials. Reuse typed desktop policy checks. Reject stale actions and test with two distinct projects.
- Use deterministic large fixtures and bounded DOM assertions. Report elapsed times separately from correctness to distinguish machine speed from missing results.
- Run the existing audits on the release revision with read permissions. Reject unexpected requests during local browser flows.
- Stage updates, retain the previous installation until health succeeds, and use non-root Linux host networking to preserve loopback binding.

## Risks / Trade-offs

Browser tests with fixtures omit storage and transport costs. Measure those independently. A container needs access to project data and tools, so document mount permissions. On health failure restore the previous program and configuration before restarting.
