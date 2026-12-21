#!/usr/bin/env bash
# Beads resolves linked worktrees through Git's common directory.
set -euo pipefail

repo_root=$(git rev-parse --show-toplevel)
bd -C "$repo_root" context --json | jq -er '
  .beads_dir | strings | select(length > 0) | "Beads workspace: " + .
'
