# Design

## Context

Reader and editor credentials already exist. The desktop applies typed changes with previously seen values. The Linux service keeps stable settings through updates.

## Goals / Non-Goals

Support everyday issue work in a browser. Keep native installation, credential management, unrestricted commands and bulk edits outside the editor grant.

## Decisions

Use the existing project identity and policy checks for each write. Route single-item creation and triage to the desktop helpers. Hide dead ends in the browser and explain discovery for empty workspaces. Only expose project reads the host can authorize. Test both fixture and real server paths. Reuse an isolated 100000 issue project for measurements.

## Risks / Trade-offs

Avoid stale permissions and out-of-scope writes when switching projects. Verify health before removing old files. Use named fixtures to distinguish an empty response from a working probe. Preserve embedded serialization and complete search.
