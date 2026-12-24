# Git History Panel Specification

## Purpose
Shows which commits, pull requests and changed lines belong to an issue or an OpenSpec change, and why they are linked to it.

## Requirements

### Requirement: Linked commits and pull requests
The issue detail and the OpenSpec change view SHALL have a "Code changes" tab that lists linked commits and pull requests. Each entry SHALL state the fact that links it: the exact issue id or change name in its text, a `branch:` label, the external reference, changed files of the OpenSpec change, or a linked commit it contains. Data SHALL be read only when the tab is opened, and only by commands that do not change anything.

#### Scenario: Commit names the issue
- **WHEN** a commit message contains the whole issue id
- **THEN** the commit is listed with short hash, subject, author, date and that reason

#### Scenario: Similar issue id
- **WHEN** a commit message contains `x.10` and the open issue is `x.1`
- **THEN** the commit is not listed

#### Scenario: Pull requests cannot be read
- **WHEN** `gh` is missing, signed out or offline, or the remote is not on GitHub
- **THEN** the tab says so and still lists the commits

#### Scenario: Project is a fork
- **WHEN** the project's own remote is a fork
- **THEN** only pull requests of the fork are listed and the tab names the repository whose pull requests are left out

#### Scenario: Project root is not a git repository
- **WHEN** the project is not in a git repository
- **THEN** the tab says so and does not ask GitHub

### Requirement: Diff viewer
Opening a commit or pull request SHALL show its files, hunks and line numbers. Added and removed lines SHALL differ by a sign and not only by colour. Diffs over the limits SHALL be cut and say how much is missing. Diff programs, text converters and pagers from git settings SHALL NOT run.

#### Scenario: Very long diff
- **WHEN** a file has more changed lines than the limit
- **THEN** the first lines are shown with the total number and a command that shows the rest

#### Scenario: Changed symbol in the code index
- **WHEN** a changed function is in the GitNexus index for the same file
- **THEN** links to its impact and code flows are shown

### Requirement: Active branch indicator in task detail header
If a git branch whose name contains the issue id exists in the project, the task detail header SHALL display a small "Active branch" badge with the branch name.

#### Scenario: Branch named after issue exists
- **WHEN** `get_git_refs_for_issue` returns a branch match for the issue id
- **THEN** the task header shows a branch badge (e.g. `feat/beads-42-fix-login`) next to the title

#### Scenario: No matching branch
- **WHEN** no branch contains the issue id
- **THEN** no branch badge is shown

### Requirement: Dolt row-history diffs alongside activity feed
The activity tab SHALL display Dolt-level field diffs for the task (from `get_dolt_history_for_issue`) interleaved with the existing `task_history` activity entries. Each Dolt diff entry shows which fields changed between Dolt commits with before/after values.

#### Scenario: Dolt history entries interleaved
- **WHEN** the user views the activity tab for a task with multiple Dolt revisions
- **THEN** Dolt diff entries appear chronologically alongside beads history entries, distinguished by a "Dolt" source label

#### Scenario: Dolt history unavailable
- **WHEN** `get_dolt_history_for_issue` returns an error or empty result
- **THEN** the existing beads history entries are shown alone with no error message displayed for the Dolt entries
