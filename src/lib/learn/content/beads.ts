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
    developer: 'Read an issue, see what blocks it, claim it, close it, and see what that frees.',
  },
  steps: [
    {
      id: 'issue',
      title: 'An issue is one piece of work',
      text: {
        manager: 'Beads is the list of work. It calls an issue a **bead**. Read the line under the title. This issue is **in progress**. Its priority is **P0**, the highest of P0 to P4. Maya has it.',
        developer: 'An issue, or **bead**, is one record in the Beads database. The line under the title holds its status, its priority from P0 (highest) to P4, who has it, and its type. It is part of `harbor-9k2`, an **epic**: a larger issue that holds others together.',
      },
      task: 'In the list on the left, open **Tide table import drops the last row of each file**.',
      done: 'This one is P0 as well, but there is no name in the line under the title. Nobody has taken it yet.',
      place: { state: { view: 'all' }, issue: { id: OVERLAPS }, mark: { tour: 'issue-row', item: 'harbor-4fd' } },
      goal: { type: 'open', issue: 'harbor-4fd' },
      commands: [{ command: 'bd show harbor-9k2.2', does: 'Prints the issue.', changes: null }],
      topic: 'beads.priority',
    },
    {
      id: 'waits',
      title: '“Open” does not mean that it can start',
      text: 'This is the calendar for the reservations. Its status is **open** and nobody has it. Even so, nobody can start on it yet, because it needs other work first. The tab **Dependencies** shows which.',
      task: 'Select **Dependencies**.',
      done: {
        manager: 'It waits for two issues. Maya has one of them. Nobody has the other one, the reservation search. That is the one to ask about.',
        developer: 'Two issues block it: `harbor-9k2.2`, which Maya has, and `harbor-9k2.3`, which nobody has. The status stays `open`. That it has to wait comes from the two links.',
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
      text: 'The view **Ready** lists the open issues that wait for no other issue. Beads works this list out from the links, so nobody has to keep it up to date.',
      task: 'Select **Ready** at the top.',
      done: 'The calendar is not in this list. **Expose reservation search endpoint** is, with the note “Unblocks 2 issues”. If somebody does it first, two others come closer to starting.',
      place: { state: { view: 'all' }, issue: { id: CALENDAR }, mark: { tour: 'view', item: 'ready' } },
      goal: { type: 'view', state: { view: 'ready' } },
      commands: [{ command: 'bd ready', does: 'Prints the same list.', changes: null }],
      topic: 'beads.ready',
    },
    {
      id: 'claim',
      title: 'Take an issue before you start',
      text: {
        manager: 'Whoever starts on an issue claims it. That puts their name on it and sets it to **in progress**. Without a claim, two people or two agents can end up doing the same work.',
        developer: 'Claiming writes down your name and sets the issue to **in progress**, in one step. If somebody else was faster, Beads refuses. That is how two people, or two agents, do not do the same work.',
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
      title: 'Write it where the work is',
      text: 'Read the two comments. Priya tried it with two browsers, and the second reservation still went through. Maya answered what is left to do. Whoever continues here, a person or an agent, finds this without asking.',
      task: 'Write a comment and select **Send**.',
      done: 'Your comment is stored with the issue. It cannot be changed or deleted afterwards.',
      place: { state: { view: 'all' }, issue: { id: OVERLAPS }, mark: { tour: 'issue-comments' } },
      goal: { type: 'comment', id: OVERLAPS },
      commands: [{ command: 'bd comments add harbor-9k2.2 "Works for me"', does: 'Adds a comment.', changes: 'Adds it to the issue.' }],
      topic: 'beads.claim',
    },
    {
      id: 'decision',
      title: 'Questions that wait for a person',
      text: {
        manager: 'Some work cannot go on until a person decides something. Such an issue has the label **human**. BeadSpec collects these questions, and everything else that needs a person, in **Needs you**.',
        developer: 'Some work cannot go on until a person decides something. You or an agent give the issue the label `human`. BeadSpec collects these issues, and everything else that needs a person, in **Needs you**.',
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
      title: 'Close it, and other work can start',
      text: 'In this step Maya has closed her issue, and you have finished the search. **Closed** means that somebody says the work is finished. Beads does not check whether that is true.',
      task: 'Select **Close**.',
      done: 'The calendar waited for exactly these two issues. Nothing holds it up any more.',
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
      done: 'Nobody touched the calendar itself. It is in this list because the last issue that blocked it was closed.',
      place: { state: { view: 'all' }, mark: { tour: 'view', item: 'ready' } },
      goal: { type: 'open', issue: CALENDAR, view: 'ready' },
      changes: [{ issue: OVERLAPS, status: 'closed' }, { issue: SEARCH, status: 'closed' }],
      topic: 'beads.ready',
    },
  ],
}
