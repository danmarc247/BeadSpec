// What does not happen automatically between the tools. The help shows a part of it, so it is loaded at the start,
// without the longer texts in together.ts. Rules as in tools.ts.
import type { Gap } from './togetherTypes'

export const GAPS: readonly Gap[] = [
  {
    id: 'merge',
    title: { manager: 'Finished work does not close its issue', developer: 'A merge does not close its issue' },
    text: {
      manager: 'Until the issue is closed, it stays in progress and your numbers are too low. Ask about issues that have not moved for a while.',
      developer: 'BeadSpec+ shows commits and pull requests that name the issue, and does not change its status. `bd orphans` lists open issues that a commit message mentions.',
    },
  },
  {
    id: 'one-way',
    title: 'Tasks are ticked in one direction only',
    text: {
      manager: 'Closing an issue ticks its task. Ticking a task does not close the issue, and opening an issue again does not remove the tick. BeadSpec+ shows ticked tasks whose issue is still open. Ask the person who did the work which of the two is right.',
      developer: 'Closing an issue ticks its task. Ticking a line in `tasks.md` closes no issue, and reopening an issue does not remove the tick. BeadSpec+ shows ticked tasks whose issue is still open. Without BeadSpec+, nothing is ticked, because OpenSpec and Beads are not connected.',
    },
  },
  {
    id: 'plan-edit',
    title: 'A changed plan does not change its issues',
    text: {
      manager: 'Issues are made from the tasks once. If the plan changes later, the issues have to be changed by hand. Importing again lists the texts that differ, and renames an issue only if you choose that.',
      developer: 'Import copies the text once. If you reword a task later, its issue keeps the old title. Importing again lists the texts that differ, and renames an issue only if you choose that.',
    },
  },
  {
    id: 'approval',
    title: '“Valid”, “complete” and “closed” do not mean approved',
    text: {
      manager: '“Valid” means that the plan has the right form. “Complete” means that all tasks are ticked. “Closed” means that the work was reported as finished. Whether the result is right has to be decided by a person.',
      developer: '`openspec validate` checks the form of the files. “Complete” counts ticks. “Closed” means that the work was reported as finished. Your tests are not run for any of them.',
    },
  },
  {
    id: 'push',
    title: { manager: 'Colleagues may see an older list', developer: '`git push` does not send the issues' },
    text: {
      manager: 'Each computer can have its own copy of the issues. A developer sets up how the copies are exchanged. Until then your colleagues do not see your changes.',
      developer: 'The Beads database is not in Git. Others get your issues with `bd dolt push` and `bd dolt pull`. Plans are in Git, so a colleague can have the plan without its issues.',
    },
  },
  {
    id: 'worktrees',
    developerOnly: true,
    title: 'Worktrees share the issues, but not the plans',
    text: 'All worktrees of a repository use one Beads database. The files in `openspec/` belong to the branch. BeadSpec+ ticks `tasks.md` in the folder that you opened, so the tick is missing in other branches until you merge.',
  },
  {
    id: 'tracker',
    title: 'Copies in Jira or Linear can be out of date',
    text: {
      manager: 'Issues are copied only when a developer starts it. If two people changed the same issue in the meantime, one of the two edits can be lost.',
      developer: 'Nothing is copied between two runs of `bd jira sync`. If both sides changed, the newer version is kept and the other edit can be lost. `--dry-run` shows what would happen.',
    },
  },
  {
    id: 'index',
    developerOnly: true,
    title: 'The GitNexus index can be out of date',
    text: 'After new commits, Impact can miss a caller. BeadSpec+ shows when the index is out of date. You have to update it yourself.',
  },
  {
    id: 'agents',
    title: 'Agents can cost money while they are not watched',
    text: {
      manager: 'Gas City can start work by a schedule. An agent can also wait for hours if its question is not seen. Look at “Needs you” in the Gas City view.',
      developer: 'Gas City can start work by a schedule (an order). An agent that waits for an answer makes no progress. Look at **Needs you** in the Gas City view, and use `gc suspend` to pause a city.',
    },
  },
]
