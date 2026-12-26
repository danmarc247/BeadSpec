# Large Projects

BeadSpec+ handles repositories with thousands of Beads issues and hundreds of OpenSpec changes. This page documents what is loaded into memory, which lists are virtualized, the enforced limits, how to tune Live Mode and optional features, and how to compact a large Beads database safely.

## What is loaded

For each open project, the Rust backend maintains one in-memory snapshot of the project's issues. All views (**All**, **Focus**, **Ready**, **Board**, **Progress**, **Needs you**, and OpenSpec change progress) read from that shared snapshot instead of querying `bd` separately per view or per change.

How the snapshot updates depends on the project configuration:

- **With the Beads event journal enabled** (**Health → Checks → Turn on live updates**): incoming journal records patch the snapshot incrementally and renew its 15-second lease, avoiding full reloads on every edit.
- **Without the journal:** a snapshot is reused across requests within a 5-second read window. After that window, BeadSpec+ checks a database fingerprint (`dolt_hashof_db()` on a Dolt server, or the latest Dolt commit hash in embedded mode) and reloads all issues only when the fingerprint changed.
- **Full reconciliation:** a full reload runs at least once every 5 minutes (300 seconds) and after writes that bypass the journal, so changes from `bd dolt pull`, merges, or direct database edits are picked up.

When a project has hundreds of imported OpenSpec changes, opening **OpenSpec** or **Progress** reads the shared issue snapshot once instead of running separate Beads queries for each change.

## Virtualization and folding

Long lists render only the rows currently visible in the viewport:

- **Task list** (**All**, **Focus**, and **Ready**)
- **Board** (columns and cards inside each column)
- **OpenSpec** change lists and requirement lists
- **Needs you**
- **Code flows**
- **Issue trackers** mapping list

Several defaults further reduce render cost on large repositories:

- **Workflow runs:** formula and Gas City runs are folded into a single row in the task list until expanded or turned off with **Fold workflow runs**.
- **Dependency graph:** switches to the text list automatically when a graph contains more than 50 issues (or in a narrow or short pane), unless the graph view is selected explicitly.
- **Code changes:** caps large diffs at 500 files and 2,000 lines per file and displays a `git` command to inspect the rest.
- **On-demand loading:** views and dialogs are loaded when opened.

## Limits

| Area | Limit | Notes |
|---|---|---|
| Activity feed | 7 days or 5,000 events per project | Retained in the local session buffer. Open an issue's **Activity** tab for its full native history |
| Changes since you last looked | 20,000 issues per project | Stored locally on this computer and shared across Git worktrees |
| Undo history across restarts | 30 days, 50 actions per project, 200 MB total | Stores deleted issues, links, and notes in the BeadSpec+ data folder |
| Notifications bell list | 50 messages per project, up to 10 projects | Older entries are dropped automatically |
| Code changes diff | 500 files, 2,000 lines per file | Reports how much was omitted and gives a `git` command for the rest |
| Code scan import | 64 MB SARIF file, first 5,000 findings | Passed, fixed, and suppressed results are excluded |
| OpenSpec artifact view | 4 MB per file | Larger Markdown files are refused instead of freezing the tab |
| Subprocess output (`bd`) | 1 MB combined stdout and stderr | Prevents oversized command output from exhausting memory |
| Dependency graph auto-list | 50 issues | Defaults to list view above 50 issues until switched manually |
| GitNexus indexing | 30-minute timeout; files over 512 KB skipped | Symbol page lists up to 30 callers and 30 callees; Impact shows up to 100 symbols per depth |

## Live Mode and refresh intervals

**Live Mode** refreshes active project data every 5, 15, or 30 seconds (default: 5 seconds).

Three safeguards prevent runaway background load:

- The issue list is loaded only when an issue changed since the last refresh.
- Live Mode pauses automatically while the application window is hidden and refreshes once when the window becomes visible again.
- A scheduled tick is skipped if a refresh for the active project is already in flight, preventing overlapping requests on embedded databases, slow disks, or SSH links.

For repositories with thousands of issues, embedded databases, or high-latency SSH connections:

- Set the Live Mode interval to **15s** or **30s**, or turn Live Mode off and refresh manually with `⌘R` / `Ctrl+R`.
- On local Dolt-server projects, enable the Beads event journal under **Health → Checks → Turn on live updates** so changes arrive incrementally instead of relying on periodic polling.
- When Live Mode and OpenSpec plan notifications are both enabled, BeadSpec+ refreshes the OpenSpec change list at most once every 15 seconds while outside the **OpenSpec** and **Progress** views. Turning off **Plans and specs** under **Settings → Notifications** stops that background check.

## What to switch off

Switch off unused tools and background checks in [Settings → Your view](./features/settings.md#your-view) to reduce work in large repositories:

- **OpenSpec:** hides OpenSpec views and stops automatic `tasks.md` checkbox ticking when issues close.
- **Gas City:** hides the Gas City view and stops city status and session queries.
- **Git & PR / Code views:** hides **Code changes**, **Impact**, **Code flows**, branch labels, and the `bd orphans` and `bd preflight` checks.
- **Ruflo integration:** hides **Memory**, **Sessions**, and **Reviews**, and avoids starting `ruflo` for those tabs.
- **Settings → Notifications:** disable **Plans and specs** or all notifications if Live Mode alerts are not needed.

In daily use on large issue lists:

- Keep the default status filter (which hides closed issues).
- Keep **Workspace scope** enabled in multi-branch or multi-worktree repositories.
- Leave **Fold workflow runs** on when formulas or Gas City create many step issues.
- In repositories indexed with [GitNexus](./features/gitnexus.md), add generated code, build outputs, and vendored folders to `.gitnexusignore`.
- In repositories with many completed OpenSpec changes, archive finished changes and remove old archive directories under **OpenSpec → Clean up** (deleted archive folders remain in Git history).

## Compacting the Beads database

Dolt stores commit history inside `.beads/`. On long-lived or agent-heavy repositories, that history can grow much larger than the active issue data.

For local projects, **Health → Checks** measures the size of `.beads/`. When the store reaches at least 50 MB and averages 25 KB or more per issue, or reaches 150 MB in total, BeadSpec+ displays a notice recommending compaction:

```bash
bd gc --skip-decay
```

`bd gc --skip-decay` compacts Dolt history and reclaims disk space while keeping every issue, including closed issues.

> [!WARNING]
> Always pass `--skip-decay`. Running garbage collection without `--skip-decay` deletes issues that have been closed for more than 90 days.
