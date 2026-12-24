## Context
Custom profiles and completion files affect the entire machine. Presets can influence agents.

## Goals / Non-Goals
Keep writes local and explicit. Avoid executing renderer-supplied scripts.

## Decisions
Use allowlisted commands. Hash a review including destination and existing inputs, then compare at confirmation. Use project-local names for templates. Keep lifecycle instructions visible for agent review.

## Risks / Trade-offs
Remote sources may change. The two profile commands may fail independently. Explain recovery.
