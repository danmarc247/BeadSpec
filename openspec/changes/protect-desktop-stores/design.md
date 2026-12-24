# Design

## Context

The store plugin ignores read errors and writes directly at exit. SettingsProvider can submit defaults before its initial read finishes.

## Goals / Non-Goals

Keep the existing JSON format and plugin client. Recovery preserves the damaged bytes without attempting to reconstruct missing data.

## Decisions

Read each known file before enabling writes. Disable automatic writes and route saves through a serialized temporary-file replacement. Keep an exclusive OS file lock in the profile and signal a second launch with a local file change. The OS releases the lock even after a crash. Only the desktop entry point acquires it.

## Risks / Trade-offs

A failed recovery copy must block writes to that store. Focus requests depend on desktop window manager policy. Browser samples and MCP have independent entry points.
