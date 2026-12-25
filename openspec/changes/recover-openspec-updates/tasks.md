## 1. Watcher status and recovery in backend

- [ ] 1.1 Report OpenSpec update mode (`watching`, `polling`, `degraded`) and last watch error in the project watcher status payload.
- [ ] 1.2 Retry failed local filesystem watches with bounded backoff and emit a recovery event once watching resumes.

## 2. Periodic fallback polling in OpenSpec view

- [ ] 2.1 Show the current update method (`Live watch` / `Polling (SSH)` / `Degraded — retrying watch`) in the OpenSpec view header.
- [ ] 2.2 Poll for OpenSpec changes on an interval while the OpenSpec view is visible for SSH projects or degraded watchers, and stop polling immediately when hidden or closed.

## 3. Verification

- [ ] 3.1 Add unit tests covering degraded watch retry recovery and SSH visibility-gated polling cleanup.
- [ ] 3.2 Run `openspec validate recover-openspec-updates --strict`, `bun run check`, and `cargo test`.
