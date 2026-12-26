# Proposal

## Why

Daily use on AILAB exposes gaps between the desktop and browser. A shutdown failure on Linux, unmeasured large projects and updates without recovery reduce confidence in both clients.

## What Changes

Measure real workflows, shorten setup, protect releases with fresh audits, support scoped browser edits and ship recoverable Linux deployments. Keep existing links read-only. Exclude public internet hosting and general shell access.

## Capabilities

### New Capabilities
- `headless-workspace` covers browser permissions, service lifetime and Linux installation.
- `workspace-entry` covers first use and finding work at scale.
- `release-privacy` covers outbound traffic and dependency checks.

### Modified Capabilities

None.

## Impact

Affects WebCompanion, the headless CLI and HTTP routes, project governance, onboarding, Ready, issue detail, OpenSpec lists, installer and release workflows. No new Tauri commands or production libraries planned. HTTP and CLI extensions require approval.
