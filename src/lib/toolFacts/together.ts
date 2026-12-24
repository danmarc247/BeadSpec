// How the tools work together, on one piece of work, and what does not happen automatically. Rules as in tools.ts.
import type { Gap, Picture, Setup, StoryStep } from './togetherTypes'

export const INTRO = {
  manager: 'BeadSpec+ shows the data of separate tools in one window. Each tool keeps its own data and has few links to the others. You don’t need all of them: Beads, the list of work, is enough to start. Add OpenSpec for written plans, and Gas City to have several coding agents running at once.',
  developer: 'BeadSpec+ shows the data of separate tools in one window and runs their commands for you. Each tool keeps its own data and works without BeadSpec+. You don’t need all of them: Beads, the list of work, is enough to start. Add OpenSpec for written plans, and Gas City to have several coding agents running at once.',
} as const

export const SETUPS: readonly Setup[] = [
  {
    id: 'beads',
    name: 'Only Beads',
    issue: 'harbor-7fq',
    fits: 'For one person or a small team, when a short description is enough to start.',
  },
  {
    id: 'openspec',
    name: 'Beads and OpenSpec',
    issue: 'harbor-9k2.2',
    fits: 'When people have to agree on what the software should do before the work starts.',
  },
  {
    id: 'gas-city',
    name: 'With Gas City',
    issue: 'harbor-9k2.2',
    fits: 'When several agents should take issues without a person starting each one.',
  },
]

export const STORY = {
  manager: 'Harbor is an invented app for a harbour office. Clerks sometimes promise the same berth to two boats. The app should refuse the second reservation.',
  developer: 'Harbor is an invented app for a harbour office. Clerks sometimes promise the same berth to two boats. The server should refuse the second reservation.',
} as const

export const STEPS: readonly StoryStep[] = [
  {
    id: 'write-issue',
    setups: ['beads'],
    title: 'Write an issue',
    text: {
      manager: 'You create the issue “Reject overlapping reservations” and describe when a reservation must be refused. Beads gives it an ID, here {issue}.',
      developer: 'You create the issue “Reject overlapping reservations” in BeadSpec+ or with `bd create`, and describe when a reservation must be refused. Beads gives it an ID, here `{issue}`.',
    },
    truth: { keeper: 'beads', text: 'Beads. What was agreed is recorded only in the description of the issue.' },
    passed: { how: 'nothing', text: 'Nothing, because only one tool is used so far.' },
  },
  {
    id: 'write-plan',
    setups: ['openspec', 'gas-city'],
    title: 'Write the plan',
    text: {
      manager: 'The plan gives the reason, and adds a promise: a reservation that overlaps another one for the same berth is rejected. Its list of tasks has an entry for this.',
      developer: 'You write an OpenSpec change. It has the requirement “The system SHALL reject a reservation that overlaps another reservation for the same berth”, and task 1.2 in `tasks.md`.',
    },
    truth: { keeper: 'openspec', text: 'OpenSpec, for what the software should do.' },
    passed: { how: 'nothing', text: 'Nothing. Beads has no link to the plan yet.' },
  },
  {
    id: 'agree',
    setups: ['openspec', 'gas-city'],
    title: 'Agree on it',
    text: {
      manager: 'The people who decide read the plan and agree to it. In BeadSpec+ you can mark each promise as accepted, to keep track of what you have read.',
      developer: 'The change is reviewed, for example in a pull request. In BeadSpec+ you can mark each requirement as accepted, to keep track of your own review.',
    },
    truth: {
      keeper: 'nobody',
      text: {
        manager: 'None of these tools. Write down who agreed in the place your team uses for decisions.',
        developer: 'None of these tools records an approval. A merged pull request can serve as one.',
      },
    },
    passed: {
      how: 'nothing',
      text: {
        manager: 'Nothing. Your marks stay in BeadSpec+ on your computer and are not visible to colleagues.',
        developer: 'Nothing. Accepted marks stay in BeadSpec+’s data folder on your computer and are not visible to OpenSpec or your colleagues.',
      },
    },
  },
  {
    id: 'import',
    setups: ['openspec', 'gas-city'],
    title: 'Turn tasks into issues',
    text: {
      manager: 'With “Import to Beads”, BeadSpec+ creates one issue for each open task of the plan, here {issue}. A preview shows what will be created. There you can leave out tasks and set which issue waits for which.',
      developer: 'With **Import to Beads**, BeadSpec+ creates an epic (one issue that holds the whole change together) and one issue for each open numbered task. Task 1.2 becomes `{issue}`. A preview shows what will be created. There you can leave out tasks and set which issue waits for which. You can change that later, with **Add a field** in the issue or with `bd dep add`.',
    },
    truth: { keeper: 'beads', text: 'From here on Beads, for who does it and how far it is. OpenSpec still holds what was agreed.' },
    passed: {
      how: 'copied',
      text: {
        manager: 'The title of each task is copied once. The issue is also linked to its plan.',
        developer: 'The task text is copied once, as the title. The label `openspec:<change>` links the issue to its change.',
      },
    },
  },
  {
    id: 'take',
    setups: ['beads', 'openspec'],
    title: 'Take the issue',
    text: {
      manager: 'Maya claims {issue}. It now has her name and is in progress, so that others do not start it as well. She may do the work herself or give it to a coding agent.',
      developer: 'Maya claims `{issue}` in BeadSpec+ or with `bd update {issue} --claim`. That sets the assignee and the status in one step. She writes the code herself or tells a coding agent to.',
    },
    truth: { keeper: 'beads', text: 'Beads, for who has the issue.' },
    passed: {
      how: 'nothing',
      text: {
        manager: 'Nothing. People and agents look at the same list.',
        developer: 'Nothing. People and agents read the same database, with `bd` or BeadSpec+’s MCP server.',
      },
    },
  },
  {
    id: 'hand-over',
    setups: ['gas-city'],
    title: 'Hand it to an agent',
    text: {
      manager: 'A developer hands {issue} to an agent in Gas City. The agent becomes its owner and starts. If it has a question, it sends a message and may wait for the answer.',
      developer: 'You run `gc sling <agent> {issue}`. Gas City starts a session if none is free, and the agent claims the issue. If it has a question, it sends mail to `human`, which means you, and may wait for the answer.',
    },
    truth: { keeper: 'beads', text: 'Beads, for who has the issue. If the agent stops, the issue is still there for another one.' },
    passed: {
      how: 'linked',
      text: {
        manager: 'The issue is not copied. Gas City adds a group, called a convoy, that points to it and counts what is closed.',
        developer: 'The issue is not copied. Gas City adds a convoy, an entry in Beads that points to the issue and counts what is closed.',
      },
    },
  },
  {
    id: 'code',
    setups: ['beads', 'openspec', 'gas-city'],
    title: { manager: 'Do the work', developer: 'Write the code' },
    text: {
      manager: 'The rule is built and tested. The developer or the agent names {issue} when saving the work, so BeadSpec+ can show it next to the issue.',
      developer: 'The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings ({issue})`.',
    },
    truth: {
      keeper: 'code',
      text: {
        manager: 'The software itself, for what it does now.',
        developer: 'The code in Git, for what the software does now. The GitNexus index is made from it and can be out of date.',
      },
    },
    passed: {
      how: 'linked',
      text: {
        manager: 'The ID links the work to the issue. The issue itself does not change.',
        developer: 'BeadSpec+ finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change.',
      },
    },
  },
  {
    id: 'close',
    setups: ['beads'],
    title: 'Check and close',
    text: {
      manager: 'Two reservations for the same berth are tried, and then {issue} is closed. Issues that waited for it can now start.',
      developer: 'The diff is reviewed, the tests are run and `{issue}` is closed. Issues that waited for it become ready.',
    },
    truth: { keeper: 'beads', text: 'Beads, for the state of the work. This setup ends here.' },
    passed: { how: 'nothing', text: 'Nothing. Later, the closed issue and its comments are the only record of why this rule exists.' },
  },
  {
    id: 'close-and-tick',
    setups: ['openspec', 'gas-city'],
    title: 'Check and close',
    text: {
      manager: 'The result is compared with the promise in the plan. Then {issue} is closed. An agent may close its own issue, so agree on who checks the result before that.',
      developer: 'The result is compared with the requirement, the diff is reviewed and the tests are run. Then `{issue}` is closed. An agent may close its own issue before the work has been reviewed.',
    },
    truth: { keeper: 'beads', text: 'Beads, for the state of the work.' },
    passed: {
      how: 'copied',
      text: {
        manager: 'BeadSpec+ ticks the matching task in the plan while the project is open. This works in one direction only.',
        developer: 'BeadSpec+ ticks task 1.2 in `tasks.md` while the project is open in it. This works in one direction only, and not for projects that you open over SSH.',
      },
    },
  },
  {
    id: 'archive',
    setups: ['openspec', 'gas-city'],
    title: { manager: 'Close the plan', developer: 'Archive the change' },
    text: {
      manager: 'When all tasks are done, the plan is closed (OpenSpec calls this archived). Its promise joins the lasting description of the product.',
      developer: 'When all tasks are done, you choose **Preview archive** and then archive, or run `openspec archive <change>`. You commit the changed files.',
    },
    truth: { keeper: 'openspec', text: 'OpenSpec, for what the software should do from now on. The closed issues stay in Beads.' },
    passed: {
      how: 'copied',
      text: {
        manager: 'The promises move from the plan into the description of the product.',
        developer: 'OpenSpec merges the requirements into `openspec/specs/` and moves the change to `openspec/changes/archive/`.',
      },
    },
  },
]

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

/** The picture. Each part answers one question, and each arrow says what passes between two parts. */
export const PICTURE = {
  openspec: { name: 'OpenSpec', question: 'What should the software do?' },
  beads: { name: 'Beads', question: 'What is to do, who has it, and is it finished?' },
  code: { name: { manager: 'The software', developer: 'The code, in Git' }, question: 'What does the software do now?' },
  import: {
    manager: '**By hand, once:** task 1.2 becomes the issue harbor-9k2.2',
    developer: '**By hand, once:** **Import to Beads** makes task 1.2 the issue `harbor-9k2.2`',
  },
  tick: {
    manager: '**Automatic:** BeadSpec+ ticks task 1.2 when harbor-9k2.2 is closed',
    developer: '**Automatic:** BeadSpec+ ticks task 1.2 in `tasks.md` when `harbor-9k2.2` is closed',
  },
  link: {
    manager: '**By hand:** the issue is named when the work is saved. **Automatic:** BeadSpec+ shows the work next to the issue',
    developer: '**By hand:** the commit message names the issue. **Automatic:** BeadSpec+ lists the commit with the issue',
  },
  workers: {
    beads: 'People and coding agents take issues, do the work and close the issues.',
    openspec: 'People and coding agents read the plan, take issues, do the work and close the issues.',
    'gas-city': 'An issue is handed to Gas City. It starts an agent, which does the work and closes the issue. People check the result.',
  },
  beadspec: 'BeadSpec+ shows all of this in one window',
} as const satisfies Picture
