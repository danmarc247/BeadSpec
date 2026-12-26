import type { Introduction } from '../types'

// Checked against the tracker view of BeadSpec+ and the help of bd 1.4.1. No tracker was contacted.
export const trackers: Introduction = {
  id: 'trackers',
  tool: 'trackers',
  title: 'Jira and other trackers: issues from outside',
  about: {
    manager: 'Compare Jira issues with your team’s work list and spot missing or conflicting details.',
    developer: 'Match Jira issues to beads, compare their fields and see how to copy an issue.',
  },
  tracker: 'jira',
  sample: 'This exercise uses sample data and never contacts Jira.',
  steps: [
    {
      id: 'read',
      title: 'One piece of work, two lists',
      text: 'A **tracker** such as Jira is where a team records issues. Beads can store a copy with a link to the original. Compare Jira on the left with this project on the right. You can also connect Linear, GitHub or GitLab in **Settings > Task source**.',
      task: 'Select **Read from Jira**.',
      done: 'The left side now shows the issues as they are in Jira. BeadSpec+ contacts Jira only when this button is selected, and changes nothing on either side.',
      place: { state: { view: 'tracker' }, mark: { tour: 'tracker-read-button' } },
      goal: { type: 'visible', mark: { tour: 'tracker-read' } },
      topic: 'beadspec.tracker',
    },
    {
      id: 'differs',
      title: 'Where the two sides disagree',
      text: 'People change issues on both sides, so an issue and its copy can drift apart. BeadSpec+ compares the title, the status and the priority. This pair is marked **Different**.',
      task: 'Open **Email the skipper and the agent when a berth is reassigned**.',
      done: 'In Jira, the shipping agent gets an email too. Here, only the skipper does. BeadSpec+ does not decide which one is right. Ask the people who made the change, and then correct the other side.',
      place: { state: { view: 'tracker' }, trackerRead: true, mark: { tour: 'tracker-row', item: 'HRB-101' } },
      goal: { type: 'view', state: { view: 'tracker', trackerRow: 'bead:harbor-9k2.5' } },
      topic: 'beadspec.tracker',
    },
    {
      id: 'missing',
      title: 'Not every issue has a copy',
      text: 'An issue marked **Only in Jira** has no copy here. A copy is necessary only for work that is done here.',
      task: 'Open the entry marked **Only in Jira**.',
      done: {
        manager: 'The harbour office reported, in Dutch, that berth 14 stays occupied after the ship has left. If your team should repair this, ask a developer to copy the issue. BeadSpec+ does not copy it.',
        developer: 'The harbour office reported, in Dutch, that berth 14 stays occupied after the ship has left. To work on it here, you copy it with `bd jira sync --pull`. BeadSpec+ does not run that command.',
      },
      place: { state: { view: 'tracker' }, trackerRead: true, mark: { tour: 'tracker-row', item: 'HRB-105' } },
      goal: { type: 'view', state: { view: 'tracker', trackerRow: 'issue:HRB-105' } },
      commands: [
        { command: 'bd jira sync --dry-run', does: 'Shows what would be copied.', changes: null },
        { command: 'bd jira sync --pull', does: 'Copies from Jira to Beads.', changes: 'Adds and updates issues in Beads.' },
        { command: 'bd jira sync --push', does: 'Copies from Beads to Jira.', changes: 'Adds and updates issues in Jira, where others see them.' },
      ],
      topic: 'beadspec.tracker',
    },
    {
      id: 'open',
      title: 'From the outside issue to the work',
      text: 'This pair is the same on both sides. The part **Jira** shows the original. The part **This project** shows the copy that your team works with. An issue in this project is also called a **bead**.',
      task: 'Select **Open bead**.',
      done: 'This is the copy: a normal issue with comments and a history. Changes here appear in Jira only after the issues are copied again.',
      place: { state: { view: 'tracker', trackerRow: 'bead:harbor-n3v' }, trackerRead: true, mark: { tour: 'tracker-open-bead' } },
      goal: { type: 'open', issue: 'harbor-n3v' },
      topic: 'beadspec.tracker',
    },
    {
      id: 'check',
      title: 'Now without help',
      text: 'One of these issues is finished in Jira, but not in this project.',
      task: 'Find it, and open its entry.',
      done: 'It is **Cache vessel lookups by MMSI**. Either it was not closed here, or it was closed in Jira too early. The person who did the work can say which.',
      place: { state: { view: 'tracker' }, trackerRead: true, mark: { tour: 'tracker-row', item: 'HRB-104' } },
      goal: { type: 'view', state: { view: 'tracker', trackerRow: 'bead:harbor-b31' } },
      topic: 'beadspec.tracker',
    },
  ],
}
