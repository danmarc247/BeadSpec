## Context
GasCity already resolves the host and running supervisor and limits response size.
## Goals / Non-Goals
Keep reads bounded and opt-in for stopped cities. Never accept arbitrary CLI arguments or URLs.
## Decisions
Use internal typed IPC, validated action parameters, TanStack city keys and sample handlers. Keep polling available across versions.
## Risks / Trade-offs
Version differences require independent error states. Mutations must never retry automatically.
