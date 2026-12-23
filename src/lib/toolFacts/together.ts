// How the tools work together, on one piece of work, and what does not happen by itself. Rules as in tools.ts.
import type { Gap, Picture, Setup, StoryStep } from './togetherTypes'

export const INTRO = {
  manager: 'BeadSpec shows the data of separate tools in one window. Each tool keeps its own data and knows little about the others. You don’t need everything: Beads, the list of work, is enough to start. Add OpenSpec for written plans, and Gas City to have several coding agents running at once.',
  developer: 'BeadSpec shows the data of separate tools in one window and runs their commands for you. Each tool keeps its own data and works without BeadSpec. You don’t need everything: Beads, the list of work, is enough to start. Add OpenSpec for written plans, and Gas City to have several coding agents running at once.',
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
      developer: 'You create the issue “Reject overlapping reservations” in BeadSpec or with `bd create`, and describe when a reservation must be refused. Beads gives it an ID, here `{issue}`.',
    },
    truth: { keeper: 'beads', text: 'Beads. The description is the only agreement there is.' },
    passed: { how: 'nothing', text: 'Nothing, because there is only one tool so far.' },
  },
  {
    id: 'write-plan',
    setups: ['openspec', 'gas-city'],
    title: 'Write the plan',
    text: {
      manager: 'The plan says why, and adds a promise: a reservation that overlaps another one for the same berth is rejected. Its list of tasks has one for this.',
      developer: 'You write an OpenSpec change. It has the requirement “The system SHALL reject a reservation that overlaps another reservation for the same berth”, and task 1.2 in `tasks.md`.',
    },
    truth: { keeper: 'openspec', text: 'OpenSpec, for what the software should do.' },
    passed: { how: 'nothing', text: 'Nothing. Beads does not know the plan yet.' },
  },
  {
    id: 'agree',
    setups: ['openspec', 'gas-city'],
    title: 'Agree on it',
    text: {
      manager: 'The people who decide read the plan and say yes. In BeadSpec you can mark each promise as accepted, to keep track of what you have read.',
      developer: 'Somebody reviews the change, for example in a pull request. In BeadSpec you can mark each requirement as accepted, to keep track of your own review.',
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
        manager: 'Nothing. Your marks stay in BeadSpec on your computer. Colleagues do not see them.',
        developer: 'Nothing. Accepted marks stay in BeadSpec’s data folder on your computer. OpenSpec and your colleagues do not see them.',
      },
    },
  },
  {
    id: 'import',
    setups: ['openspec', 'gas-city'],
    title: 'Turn tasks into issues',
    text: {
      manager: 'With “Import to Beads”, BeadSpec creates one issue for each open task of the plan. Ours is {issue}. Then somebody adds which issue waits for which, because the import does not do that.',
      developer: 'With **Import to Beads**, BeadSpec creates an epic (one issue that holds the whole change together) and one issue for each open numbered task. Task 1.2 becomes `{issue}`. The import does not know which task waits for which. You add that yourself, for example with `bd dep add`.',
    },
    truth: { keeper: 'beads', text: 'From here on Beads, for who does it and how far it is. OpenSpec still holds what was agreed.' },
    passed: {
      how: 'copied',
      text: {
        manager: 'The title of each task is copied once. The issue also remembers which plan it belongs to.',
        developer: 'The task text is copied once, as the title. The label `openspec:<change>` links the issue to its change.',
      },
    },
  },
  {
    id: 'take',
    setups: ['beads', 'openspec'],
    title: 'Take the issue',
    text: {
      manager: 'Maya claims {issue}. It now has her name and is in progress, so nobody else starts it. She may do the work herself or give it to a coding agent.',
      developer: 'Maya claims `{issue}` in BeadSpec or with `bd update {issue} --claim`. That sets the assignee and the status in one step. She writes the code herself or tells a coding agent to.',
    },
    truth: { keeper: 'beads', text: 'Beads, for who has the issue.' },
    passed: {
      how: 'nothing',
      text: {
        manager: 'Nothing. People and agents look at the same list.',
        developer: 'Nothing. People and agents read the same database, with `bd` or BeadSpec’s MCP server.',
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
      manager: 'The rule is built and tested. The developer or the agent names {issue} when saving the work, so BeadSpec can show it next to the issue.',
      developer: 'The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings ({issue})`.',
    },
    truth: {
      keeper: 'code',
      text: {
        manager: 'The software itself, for what it really does.',
        developer: 'The code in Git, for what the software really does. The GitNexus index is made from it and can be out of date.',
      },
    },
    passed: {
      how: 'linked',
      text: {
        manager: 'The ID links the work to the issue. The issue itself does not change.',
        developer: 'BeadSpec finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change.',
      },
    },
  },
  {
    id: 'close',
    setups: ['beads'],
    title: 'Check and close',
    text: {
      manager: 'Somebody tries two reservations for the same berth, and then closes {issue}. Issues that waited for it can now start.',
      developer: 'Somebody reviews the diff, runs the tests and closes `{issue}`. Issues that waited for it become ready.',
    },
    truth: { keeper: 'beads', text: 'Beads, for the state of the work. That is the end of this setup.' },
    passed: { how: 'nothing', text: 'Nothing. Later, the closed issue and its comments are the only record of why this rule exists.' },
  },
  {
    id: 'close-and-tick',
    setups: ['openspec', 'gas-city'],
    title: 'Check and close',
    text: {
      manager: 'Somebody compares the result with the promise in the plan. Then {issue} is closed. An agent may close its own issue, so agree who checks before that.',
      developer: 'Somebody compares the result with the requirement, reviews the diff and runs the tests. Then `{issue}` is closed. An agent may close its own issue before anyone has looked.',
    },
    truth: { keeper: 'beads', text: 'Beads, for the state of the work.' },
    passed: {
      how: 'copied',
      text: {
        manager: 'BeadSpec ticks the matching task in the plan while the project is open. This works in one direction only.',
        developer: 'BeadSpec ticks task 1.2 in `tasks.md` while the project is open in it. This works in one direction only, and not for projects that you open over SSH.',
      },
    },
  },
  {
    id: 'archive',
    setups: ['openspec', 'gas-city'],
    title: { manager: 'Close the plan', developer: 'Archive the change' },
    text: {
      manager: 'When all tasks are done, somebody closes the plan (OpenSpec calls this archived). Its promise joins the lasting description of the product.',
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
      manager: 'If nobody closes the issue, it stays in progress and your numbers are too low. Ask about issues that have not moved for a while.',
      developer: 'BeadSpec shows commits and pull requests that name the issue, and leaves its status alone. `bd orphans` lists open issues that a commit message mentions.',
    },
  },
  {
    id: 'one-way',
    title: 'Ticks in the plan go one way',
    text: {
      manager: 'Closing an issue ticks its task. Ticking a task does not close the issue, and opening an issue again does not remove the tick. BeadSpec shows ticked tasks whose issue is still open. Ask whoever did the work which is right.',
      developer: 'Closing an issue ticks its task. Ticking a line in `tasks.md` closes no issue, and reopening an issue does not remove the tick. BeadSpec shows ticked tasks whose issue is still open. Without BeadSpec, nothing ticks the tasks: OpenSpec and Beads do not know each other.',
    },
  },
  {
    id: 'plan-edit',
    title: 'A changed plan does not change its issues',
    text: {
      manager: 'Issues are made from the tasks once. If the plan changes later, somebody has to change the issues as well. Importing again only adds tasks that have no issue yet.',
      developer: 'Import copies the text once. If you reword a task later, its issue keeps the old title, and BeadSpec leaves a pair alone when it cannot tell whether they still belong together. Importing again only adds tasks that have no issue yet.',
    },
  },
  {
    id: 'approval',
    title: 'Valid, complete and closed are not approved',
    text: {
      manager: '“Valid” means that the plan has the right form. “Complete” means that all tasks are ticked. “Closed” means that somebody said the work is finished. Only a person can say that it is right.',
      developer: '`openspec validate` checks the form of the files. “Complete” counts ticks. “Closed” is what the last worker said. None of them runs your tests.',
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
    text: 'All worktrees of a repository use one Beads database. The files in `openspec/` belong to the branch. BeadSpec ticks `tasks.md` in the folder that you opened, so the tick is missing in other branches until you merge.',
  },
  {
    id: 'tracker',
    title: 'The copy in Jira or Linear gets old',
    text: {
      manager: 'Issues are copied only when somebody starts it. If two people changed the same issue in the meantime, one of the two edits can be lost.',
      developer: 'Nothing is copied between two runs of `bd jira sync`. If both sides changed, the newer version wins and the other edit can be lost. `--dry-run` shows what would happen.',
    },
  },
  {
    id: 'index',
    developerOnly: true,
    title: 'GitNexus describes an older commit',
    text: 'After new commits, Impact can miss a caller. BeadSpec says that the index is out of date, and you update it.',
  },
  {
    id: 'agents',
    title: 'Agents spend money while nobody looks',
    text: {
      manager: 'Gas City can start work by a schedule. An agent can also wait for hours for an answer that nobody saw. Look at “Needs you” in the Gas City view.',
      developer: 'Gas City can start work by a schedule (an order). An agent that waits for an answer makes no progress. Look at **Needs you** in the Gas City view, and use `gc suspend` to pause a city.',
    },
  },
]

/** The picture. Each part answers one question, and each arrow says what passes between two parts. */
export const PICTURE = {
  openspec: { name: 'OpenSpec', question: 'What should the software do?' },
  beads: { name: 'Beads', question: 'What is to do, who has it, and is it finished?' },
  code: { name: { manager: 'The software', developer: 'The code, in Git' }, question: 'What does the software really do?' },
  import: {
    manager: '**By hand, once:** task 1.2 becomes the issue harbor-9k2.2',
    developer: '**By hand, once:** **Import to Beads** makes task 1.2 the issue `harbor-9k2.2`',
  },
  tick: {
    manager: '**By itself:** BeadSpec ticks task 1.2 when harbor-9k2.2 is closed',
    developer: '**By itself:** BeadSpec ticks task 1.2 in `tasks.md` when `harbor-9k2.2` is closed',
  },
  link: {
    manager: '**By hand:** whoever saves the work names the issue. **By itself:** BeadSpec shows the work next to it',
    developer: '**By hand:** the commit message names the issue. **By itself:** BeadSpec lists the commit with the issue',
  },
  workers: {
    beads: 'People and coding agents take issues, do the work and close the issues.',
    openspec: 'People and coding agents read the plan, take issues, do the work and close the issues.',
    'gas-city': 'Somebody hands an issue to Gas City. It starts an agent, which does the work and closes the issue. People check the result.',
  },
  beadspec: 'BeadSpec shows all of this in one window',
} as const satisfies Picture
