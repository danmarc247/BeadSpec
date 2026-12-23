# Views

The navigation bar at the top of the window lists the views. Which ones appear depends on the project and on the parts that are switched on in **Settings → Your view**.

| View | What it shows | Appears |
|---|---|---|
| **Needs you** | Questions, decisions and stuck work that wait for a person. See [Needs you](/guide/features/needs-you) | Always |
| **All** | All issues of the project | With Beads |
| **Focus** | Issues assigned to you | With Beads |
| **Ready** | Issues without open blockers | With Beads |
| **Progress** | How far open plans and items are | With Beads or OpenSpec |
| **Health** | Checks, worker findings, formulas, sessions and reviews | With Beads |
| **Activity** | Recent events in the project | Always |
| **Code flows** | How the code runs, from a GitNexus index | When **Git & PR / Code views** is on |
| **Memory** | Notes that agents saved with Ruflo. See [Ruflo Memory](/guide/features/ruflo-memory) | When Ruflo is installed and switched on |
| **OpenSpec** | Changes and specs. See [OpenSpec Browser](/guide/features/openspec-browser) | When OpenSpec is switched on |
| **Gas City** | Teams of coding agents and their work. See [Gas City](/guide/features/gas-city) | When Gas City is switched on |
| Name of your tracker | Which bead belongs to which outside issue. See [Issue Trackers](/guide/features/issue-trackers) | When **Settings → Task source → Issue tracker** is on |

In a project without Beads, the views OpenSpec, Gas City and Code flows appear only if the project has the data for them.

## All

Shows every issue in the project. The filter bar narrows the list by status, assignee, priority, label or text. See [Task List](/guide/features/task-list).

## Focus

Shows the issues assigned to you. The name is set in **Settings → Your view → Your name**.

## Ready

Shows the issues that can be started because no open issue blocks them. A note at an issue says what unblocked it and how many issues it unblocks.

## Progress

Shows how much of each plan is done, what is worked on now, what is stuck and what can start next. A plan is an OpenSpec change or a group of issues.

**Period:** 1 hour, 6 hours, 24 hours, 7 days or 30 days, always ending now. It sets what counts as finished, added and closed. The chart shows the period and the one before it.

**Pace:** finished items per active hour, and the median time from start to close. An active hour is an hour by the clock in which at least one item was finished. The time from start to close needs items that were set to in progress before they were closed.

**Estimate:** the work left as a range of active hours, such as "About 5 to 9 active hours of work left". It uses the last 7 days and needs at least 10 finished items in 4 active hours. If there is no estimate, the view gives the reason.

Work in progress is marked when it has had no recorded change for 4 hours. **How this is counted** has all the rules. **Copy status report** and **Print** use the chosen period.

## Health

See [Health & Formulas](/guide/features/health-and-formulas) for details.

- **Checks** runs `bd` diagnostics on the project and says what they found: the Beads setup, incomplete descriptions, forgotten issues, and issues that look finished but are still open. The checks run when the tab is opened, and again with **Check again**.
- **Worker findings** lists issues that background workers filed.
- **Formulas** lists the `bd` workflow formulas of the project. **Pour** runs a formula after a confirmation and shows its output.
- **Sessions** and **Reviews** show what coding agents saved about their runs, and the reviews they wrote.
