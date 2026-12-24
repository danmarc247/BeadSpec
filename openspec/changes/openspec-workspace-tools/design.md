# Design

## Context

The existing managed OpenSpec runner handles installation settings, command timeouts and structured reports.

## Goals / Non-Goals

Provide on-demand reports and clear terminal handoffs. Preserve existing project edit and archive behavior.

## Decisions

Map report names to fixed argument lists in Rust. Never pass an arbitrary command line from the renderer. Keep reports in dialog state, scoped to the current project. Show returned detail as text with useful summaries and never render it as HTML. Make administrative operations copyable, with no automatic execution.

## Risks / Trade-offs

Older CLI versions lack some reports. Show failures and the exact command so users can retry or check their installed CLI. Hide machine-specific reports in samples.

## Local management

Use a separate command for explicit writes. Only local projects are eligible. Select from fixed operations and tool IDs and validate any schema, preset or workset name. Never pass user paths, URLs or shell fragments to OpenSpec. Link only reviewed local presets below the project. Exclude forced updates and overwrites. Show the CLI output and refresh the relevant state.

## Registration identity

Select store IDs and workset names from CLI reports. Resolve additional workset folders against the local store registry again on confirmation. Bind the preview to the resulting command and selected registrations. Use only unregister and workset metadata removal. Never call store remove.
