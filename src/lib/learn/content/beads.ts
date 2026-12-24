import type { Introduction } from '../types'

const OVERLAPS = 'harbor-9k2.2'
const SEARCH = 'harbor-9k2.3'
const CALENDAR = 'harbor-9k2.4'

// Checked against bd 1.4.1.
export const beads: Introduction = {
  id: 'beads',
  tool: 'beads',
  title: 'Beads: the list of work',
  about: {
    manager: 'Read an issue, see what holds it up, and find out what can start next.',
    developer: 'Read an issue, see what blocks it, claim it, close it, and see which issues can start then.',
  },
  steps: [
    {
      id: 'issue',
      title: 'An issue is one piece of work',
      text: {
        manager: 'Beads is the list of work. It calls an issue a **bead**. Read the line under the title. This issue is **in progress**. Its priority is **P0**, the highest of P0 to P4. It is assigned to Maya.',
        developer: 'An issue, or **bead**, is one record in the Beads database. The line under the title holds its status, its priority from P0 (highest) to P4, who has it, and its type. It is part of `harbor-9k2`, an **epic**: a larger issue that holds others together.',
      },
      task: 'In the list on the left, open **Tide table import drops the last row of each file**.',
      done: 'This issue is P0 as well. The line under its title has no name, because it has not been taken yet.',
      place: { state: { view: 'all' }, issue: { id: OVERLAPS }, mark: { tour: 'issue-row', item: 'harbor-4fd' } },
      goal: { type: 'open', issue: 'harbor-4fd' },
      commands: [{ command: 'bd show harbor-9k2.2', does: 'Prints the issue.', changes: null }],
      topic: 'beads.priority',
    },
    {
      id: 'waits',
      title: 'An open issue may have to wait',
      text: 'This is the calendar for the reservations. Its status is **open** and it is not assigned. It cannot be started yet, because it needs other work first. The tab **Dependencies** shows which.',
      task: 'Select **Dependencies**.',
      done: {
        manager: 'It waits for two issues. One is assigned to Maya. The other one, the reservation search, is not assigned, so ask about it first.',
        developer: 'Two issues block it: `harbor-9k2.2`, which is assigned to Maya, and `harbor-9k2.3`, which is not assigned. The status of the calendar stays `open`; only the two links show that it has to wait.',
      },
      place: { state: { view: 'all' }, issue: { id: CALENDAR }, mark: { tour: 'issue-tab', item: 'dependencies' } },
      goal: { type: 'open', issue: CALENDAR, tab: 'dependencies' },
      commands: [
        { command: 'bd dep tree harbor-9k2.4', does: 'Prints what it waits for.', changes: null },
        { command: 'bd dep add harbor-9k2.4 harbor-9k2.3', does: 'Makes the first issue wait for the second.', changes: 'Adds a link.' },
      ],
      topic: 'beads.blocked',
    },
    {
      id: 'ready',
      title: 'What can start now',
      text: 'The view **Ready** lists the open issues that wait for no other issue. Beads makes this list from the links, so it does not have to be kept up to date by hand.',
      task: 'Select **Ready** at the top.',
      done: 'The calendar is not in this list. **Expose reservation search endpoint** is, with the note “Unblocks 2 issues”, because two other issues wait for it.',
      place: { state: { view: 'all' }, issue: { id: CALENDAR }, mark: { tour: 'view', item: 'ready' } },
      goal: { type: 'view', state: { view: 'ready' } },
      commands: [{ command: 'bd ready', does: 'Prints the same list.', changes: null }],
      topic: 'beads.ready',
    },
    {
      id: 'claim',
      title: 'Take an issue before you start',
      text: {
        manager: 'An issue is claimed before the work on it starts. Claiming assigns it to you and sets it to **in progress**. Without a claim, two people or two agents can end up doing the same work.',
        developer: 'Claiming assigns the issue to you and sets it to **in progress**, in one step. If the issue is already taken, Beads refuses the claim. This keeps two people, or two agents, from doing the same work.',
      },
      task: 'Select **Claim**.',
      done: 'The issue is in progress and has left the list of what can start. Everybody who works with this project can see that it is taken.',
      place: { state: { view: 'ready' }, issue: { id: SEARCH }, mark: { tour: 'issue-claim' } },
      goal: { type: 'issue', id: SEARCH, status: 'in_progress' },
      commands: [{ command: 'bd update harbor-9k2.3 --claim', does: 'Claims it.', changes: 'Sets the name and the status.' }],
      topic: 'beads.claim',
    },
    {
      id: 'comment',
      title: 'Comments are stored with the issue',
      text: 'Read the two comments. Priya tried it with two browsers, and the second reservation still went through. Maya answered what is left to do. A person or an agent who continues the work can read this in the issue.',
      task: 'Write a comment and select **Send**.',
      done: 'Your comment is now part of the issue. It cannot be changed or deleted afterwards.',
      place: { state: { view: 'all' }, issue: { id: OVERLAPS }, mark: { tour: 'issue-comments' } },
      goal: { type: 'comment', id: OVERLAPS },
      commands: [{ command: 'bd comments add harbor-9k2.2 "Works for me"', does: 'Adds a comment.', changes: 'Adds it to the issue.' }],
      topic: 'beads.claim',
    },
    {
      id: 'decision',
      title: 'Questions that wait for a person',
      text: {
        manager: 'Some work cannot go on until a person decides something. Such an issue has the label **human**. BeadSpec+ collects these questions, and everything else that needs a person, in **Needs you**.',
        developer: 'Some work cannot go on until a person decides something. You or an agent give the issue the label `human`. BeadSpec+ collects these issues, and everything else that needs a person, in **Needs you**.',
      },
      task: 'Open **Needs you**, then select **Decide the retention period for vessel positions**.',
      done: 'You see the question with its three options. An answer can settle it and close the issue, or go back to the people who asked, so that they can continue.',
      place: { state: { view: 'all' }, mark: { tour: 'needs-you-nav' } },
      goal: { type: 'visible', mark: { tour: 'needs-you-detail', item: 'harbor-n3v' } },
      commands: [
        { command: 'bd label add harbor-9k2.3 human', does: 'Asks a person.', changes: 'Adds the label.' },
        { command: 'bd human list', does: 'Lists the open questions.', changes: null },
      ],
      topic: 'beads.decision',
    },
    {
      id: 'close',
      title: 'Closing an issue unblocks other work',
      text: 'In this step Maya has closed her issue, and you have finished the search. **Closed** means that the work was reported as finished. Beads does not check whether that is true.',
      task: 'Select **Close**.',
      done: 'The calendar waited only for these two issues, so it can start now.',
      place: { state: { view: 'all' }, issue: { id: SEARCH }, mark: { tour: 'issue-close' } },
      goal: { type: 'issue', id: SEARCH, status: 'closed' },
      changes: [{ issue: OVERLAPS, status: 'closed' }, { issue: SEARCH, status: 'in_progress', assignee: 'me' }],
      commands: [
        { command: 'bd close harbor-9k2.3 --reason "Search works"', does: 'Closes it.', changes: 'Sets it to closed.' },
        { command: 'bd reopen harbor-9k2.3', does: 'Undoes that.', changes: 'Sets it to open.' },
      ],
      topic: 'beads.claim',
    },
    {
      id: 'check',
      title: 'Now without help',
      text: 'Both issues that the calendar waited for are closed.',
      task: 'Find **Reservation calendar view** in the list of what can start now, and open it.',
      done: 'The calendar itself was not changed. It is in this list because the last issue that blocked it was closed.',
      place: { state: { view: 'all' }, mark: { tour: 'view', item: 'ready' } },
      goal: { type: 'open', issue: CALENDAR, view: 'ready' },
      changes: [{ issue: OVERLAPS, status: 'closed' }, { issue: SEARCH, status: 'closed' }],
      topic: 'beads.ready',
    },
  ],
}
