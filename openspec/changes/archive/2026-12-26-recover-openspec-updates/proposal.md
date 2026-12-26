## Why

A failed filesystem watch leaves the list stale. SSH projects have no local watcher.

## What Changes

Show how OpenSpec refreshes, retry failed watches, and refresh visible remote or degraded views periodically.

## Impact

- Affected specs: openspec-change-browser
- Affected code: project watchers and the OpenSpec view
