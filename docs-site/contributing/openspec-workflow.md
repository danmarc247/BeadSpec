# OpenSpec Workflow

BeadSpec uses **OpenSpec** for all feature changes that are not trivial.

## What is OpenSpec?

With OpenSpec, a significant change is described in a set of Markdown documents before code is written.

Each change lives in `openspec/changes/<change-id>/` and produces:

| Artifact | Purpose |
|---|---|
| `proposal.md` | Problem statement and context |
| `specs/<capability>/spec.md` | Agreed behavior, acceptance criteria, edge cases |
| `design.md` | Technical decisions and trade-offs |
| `tasks.md` | Implementation checklist linked to Beads issues |

The canonical feature specs (not in-flight changes) live in `openspec/specs/<feature-name>/spec.md`.

## When to use OpenSpec

**Required** when your change affects:
- Tauri command signatures or IPC types
- User-visible behavior
- Data model or database schema
- Acceptance criteria for an existing spec

**Not required** for:
- Bug fixes with obvious correct behavior
- Documentation updates
- Refactors with no behavior change
- Typo fixes

If you are not sure, ask in your pull request.

## External contributor workflow

External contributors do not have to create OpenSpec documents. Describe the change in your PR:

- What user problem does it solve?
- What is the expected behavior (acceptance criteria)?
- What edge cases did you consider?

The maintainer will create the OpenSpec artifacts as needed and link them to the PR.

## How issues link back to changes

When you use **Import to Beads** (via the OpenSpec Browser in BeadSpec, or the `openspec-beads-import` skill), each created Beads issue is automatically labelled `openspec:<change-id>`. The OpenSpec view uses that label to find related issues and count progress.

Add the same label to follow-up issues that you create yourself:

```bash
bd update <issue-id> --add-label openspec:<change-id>
```

Issues without the label are not counted.

## Reviewing existing specs

Before implementing a feature or fix, check whether a spec exists:

```
openspec/specs/<feature>/spec.md
```

The feature directories match the areas listed in [Architecture](/contributing/architecture):
`task-list`, `dependency-graph`, `task-workspace`, `bd-health-panel`, `bd-formulas`, `quick-capture`, `openspec-change-browser`, `ruflo-memory-panel`, `notifications`, `app-settings`, etc.

If the spec disagrees with current behavior, the spec applies. If you think that the spec is wrong, raise it before you implement the change.
