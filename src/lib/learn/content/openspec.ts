import type { Introduction } from '../types'

const BERTHS = 'add-berth-reservations'
const WIND = 'wind-warnings'

// Checked against openspec 2.4.2.
export const openspec: Introduction = {
  id: 'openspec',
  tool: 'openspec',
  title: 'OpenSpec: the written plan',
  about: {
    manager: 'Read a plan, check what it promises, comment on it, and see what is left before it can be closed.',
    developer: 'Read a change, review its requirements, follow it into Beads, and see what archiving does.',
  },
  steps: [
    {
      id: 'change',
      title: { manager: 'A plan comes before the work', developer: 'A change is a folder with a plan' },
      text: {
        manager: 'OpenSpec calls a written plan a **change**. This one is meant to end double bookings of berths. The card counts two things: **spec** is the task list of the plan, **beads** are its issues.',
        developer: 'This card is the folder `openspec/changes/add-berth-reservations/`. It counts two things: **spec** are the ticked lines in `tasks.md`, **beads** are the closed issues in Beads.',
      },
      task: 'Select **proposal** on this card.',
      done: {
        manager: 'The proposal says why: about twice a week in summer, two boats get the same berth. Below that it lists what will change. If a wish is not in there, it is not part of this plan.',
        developer: 'This is the file `proposal.md`, as it is in the project. It says why, and what will change. You review it like any other file, for example in a pull request.',
      },
      place: { state: { view: 'changes' }, mark: { tour: 'openspec-change', item: BERTHS } },
      goal: { type: 'document', change: BERTHS, file: 'proposal.md' },
      commands: [
        { command: 'openspec list', does: 'Lists the changes.', changes: null },
        { command: 'openspec show add-berth-reservations', does: 'Prints this one.', changes: null },
        { command: 'openspec new change my-change', does: 'Starts a new one.', changes: 'Adds a folder in `openspec/changes/`.' },
      ],
      topic: 'openspec.change',
    },
    {
      id: 'requirement',
      title: 'A requirement can be checked',
      text: {
        manager: 'A **requirement** says what the software must do. Its examples show what that means: **when** this happens, **then** that must follow. Here, a boat may arrive at 12:00 if the one before leaves at 12:00.',
        developer: 'A **requirement** is one rule with SHALL. Its scenarios say GIVEN, WHEN and THEN, and each of them can become a test. This one settles two edge cases: the status is 409, and two ranges that only touch do not overlap.',
      },
      task: 'Read it, then select **Accept**.',
      done: 'This mark helps you with your own review, and is stored on this computer only. OpenSpec does not record who agreed to a plan. Your team has to settle that itself.',
      place: {
        state: { view: 'changes', openspec: { change: BERTHS, section: 'requirements', requirement: 'berth-reservations\nReject overlapping reservations' } },
        mark: { tour: 'openspec-requirement', item: 'Reject overlapping reservations' },
      },
      goal: { type: 'accepted', change: BERTHS },
      topic: 'openspec.requirement',
    },
    {
      id: 'difference',
      title: 'What would be different',
      text: 'The software already sends emails. This plan changes the rule for them. New words are marked and old ones are struck through: emails go out within 1 minute instead of 5, and are tried for 24 hours instead of 6.',
      task: 'Select **Comment** on this requirement, write a question, and save it.',
      done: '**Copy feedback** at the top collects your comments as one text. You give it to whoever writes the plan, a person or an agent. The plan itself has not changed.',
      place: {
        state: { view: 'changes', openspec: { change: BERTHS, section: 'requirements', requirement: 'notifications\nEmail delivery' } },
        mark: { tour: 'openspec-requirement', item: 'Email delivery' },
      },
      goal: { type: 'review-comment', change: BERTHS },
      topic: 'openspec.review',
    },
    {
      id: 'issues',
      title: 'From the plan to issues',
      text: {
        manager: 'The tasks of this plan were copied to Beads, where they are issues with a name and a status. BeadSpec ticks a task in the plan when its issues are closed. If the plan changes later, the issues stay as they are, and somebody has to adjust them.',
        developer: '**Import to Beads** creates one issue per task, and an **epic** that holds them together. BeadSpec ticks the task in `tasks.md` when all its issues are closed. The other way round, nothing happens: if you edit the plan, the issues stay as they are.',
      },
      task: 'Under **Linked issues**, select **Open harbor-9k2**.',
      done: 'This page belongs to the epic, the issue that holds the work of this plan together. It shows which of its issues are closed, under way, or have to wait.',
      place: { state: { view: 'changes', openspec: { change: BERTHS, section: 'overview' } }, mark: { tour: 'openspec-linked-issues' } },
      goal: { type: 'epic', change: BERTHS },
      topic: 'openspec.import',
    },
    {
      id: 'specs',
      title: 'What the software must do today',
      text: {
        manager: 'A plan describes what should become different. The **specs** describe what already applies. When a plan is closed (OpenSpec calls this archived), its requirements move there.',
        developer: 'A change describes a difference. The **specs** in `openspec/specs/` describe what already applies. When a change is archived, its requirements are merged into them.',
      },
      task: 'Select **Specs**.',
      done: {
        manager: 'Next to **berth-reservations** it says “Not archived yet”. Its requirements exist only in the plan so far.',
        developer: 'Next to **berth-reservations** it says “Not archived yet”. There is no spec file for it; its requirements exist only in the change.',
      },
      place: { state: { view: 'changes' }, mark: { tour: 'openspec-specs-tab' } },
      goal: { type: 'view', state: { view: 'changes', openspec: { tab: 'specs' } } },
      topic: 'openspec.spec',
    },
    {
      id: 'finish',
      title: { manager: 'Close a finished plan', developer: 'Archive a finished change' },
      text: {
        manager: 'All 7 tasks of this plan are ticked, so BeadSpec suggests closing it. But look at **Linked issues**: 0 of 1 is closed. The two lists disagree, and only the team can say which one is right.',
        developer: 'All 7 tasks are ticked, so BeadSpec suggests archiving. But under **Linked issues**, 0 of 1 is closed. The two lists disagree, and neither tool knows which one is right.',
      },
      task: 'Select **Preview archive**. That changes nothing.',
      done: {
        manager: 'This is what the specs would gain. Only **Archive change** really closes the plan, and it cannot be undone here. In a real project, ask about the open issue first.',
        developer: 'BeadSpec tried it on a copy and shows what the specs would gain. Only **Archive change** moves the folder. There is no undo here, except going back in Git.',
      },
      place: { state: { view: 'changes', openspec: { change: WIND, section: 'overview' } }, mark: { tour: 'openspec-next-step' } },
      goal: { type: 'visible', mark: { tour: 'openspec-archive-preview' } },
      commands: [
        { command: 'openspec validate wind-warnings', does: 'Checks the form of the files.', changes: null },
        { command: 'openspec archive wind-warnings', does: 'Archives the change.', changes: 'Merges its requirements into `openspec/specs/` and moves the folder.' },
      ],
      topic: 'openspec.archive',
    },
    {
      id: 'check',
      title: 'Now without help',
      text: 'One of these plans is only an idea so far. It has a proposal, but nobody has written its tasks yet.',
      task: 'Find it, and select **Review** on its card.',
      done: 'It is **offline-tablets**. Without tasks and issues there is nothing to count, so there is no progress to report either.',
      place: { state: { view: 'changes' }, mark: { tour: 'openspec-change', item: 'offline-tablets' } },
      goal: { type: 'view', state: { view: 'changes', openspec: { change: 'offline-tablets' } } },
      topic: 'openspec.new',
    },
  ],
}
