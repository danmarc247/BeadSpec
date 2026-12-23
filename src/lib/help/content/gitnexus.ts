// GitNexus is under the PolyForm Noncommercial licence. Every text here is our own; copy nothing
// from its README, its help output or its website. Checked against `gitnexus` 1.6.12.
import type { ProductHelp } from '../types'

export const GITNEXUS_LICENCE = {
  name: 'PolyForm Noncommercial 1.0.0',
  url: 'https://polyformproject.org/licenses/noncommercial/1.0.0',
} as const

export const GITNEXUS_HELP = {
  id: 'gitnexus',
  name: 'GitNexus',
  summary: 'Optional. Reads your code and draws a map of what calls what. Not free for commercial use.',
  module: 'git',
  developerOnly: true,
  checked: { version: '1.6.12', date: '2026-12-23' },
  licence: GITNEXUS_LICENCE.name,
  source: { label: 'GitNexus on GitHub', url: 'https://github.com/abhigyanpatwari/GitNexus' },
  topics: [
    {
      id: 'gitnexus.what',
      kind: 'explain',
      title: 'What is GitNexus?',
      text: `GitNexus is a separate program that reads your source code and records which function calls which. The result is a map. BeadSpec uses it to answer two questions: how does this code run, and what does a change affect?

A parser makes the map, not an AI model. It stays on your computer. The page “What is GitNexus?” in Code flows has a picture and a worked example.`,
      keywords: ['code map', 'graph', 'call graph', 'knowledge graph'],
      related: ['gitnexus.index', 'gitnexus.impact', 'gitnexus.limits', 'gitnexus.licence'],
    },
    {
      id: 'gitnexus.index',
      kind: 'explain',
      title: 'What is the code index?',
      text: `The index is the map, stored as a database. It describes the code at one commit. After new commits it is out of date until you update it, and edits you have not committed are not counted.

It is in \`.gitnexus/\` in your project. Git ignores that folder. The index also holds copies of your source text, so treat it like the source itself. GitNexus keeps a list of indexed projects in \`.gitnexus\` in your home folder.`,
      keywords: ['database', 'out of date', 'stale', 'up to date', 'behind', '.gitnexus', 'storage', 'privacy'],
      related: ['gitnexus.setup', 'gitnexus.stale', 'gitnexus.remove'],
      commands: [
        { command: 'gitnexus status', does: 'Says whether the index fits the code.', changes: null },
        { command: 'gitnexus list', does: 'Lists the indexed projects.', changes: null },
      ],
    },
    {
      id: 'gitnexus.flows',
      kind: 'explain',
      title: 'What is a code flow?',
      text: `A flow is one path through your code, from a first function to a last one, step by step. It helps you to read code that somebody else wrote.

The list is a selection. A path that is missing from it can still exist. GitNexus itself calls a flow a “process”. A **cluster** is a group of functions that work closely together; GitNexus finds and names these groups itself.`,
      keywords: ['process', 'path', 'cluster', 'steps', 'execution'],
      related: ['gitnexus.impact', 'gitnexus.limits'],
    },
    {
      id: 'gitnexus.impact',
      kind: 'explain',
      title: 'What does Impact tell me?',
      text: `Impact lists the code that depends on a function: first the direct callers, then the callers of those. Read it before you change the function, to know what to test.

The risk level comes from counting. It knows nothing about what your product does, so read the names too. You find Impact as a tab of every issue.`,
      keywords: ['risk', 'callers', 'depends', 'affects', 'blast radius', 'used by', 'low', 'medium', 'high', 'unknown'],
      related: ['gitnexus.limits', 'gitnexus.flows', 'gitnexus.check-impact'],
      commands: [
        { command: 'gitnexus impact <function>', does: 'Lists what depends on it.', changes: null },
        { command: 'gitnexus context <function>', does: 'Lists its callers and what it calls.', changes: null },
      ],
    },
    {
      id: 'gitnexus.limits',
      kind: 'explain',
      title: 'When the map shows nothing',
      text: `“No callers” means that the index has none. It does not prove that the code is unused. These are easy to miss:

- functions that are started by name, for example from a table of jobs
- calls between two languages
- edits made after the last update
- files larger than 512 KB, which GitNexus skips

Search all text for the name before you delete anything.`,
      keywords: ['unused', 'dead code', 'missing', 'zero callers', 'risk unknown', 'wrong'],
      related: ['gitnexus.impact', 'gitnexus.stale'],
    },
    {
      id: 'gitnexus.licence',
      kind: 'explain',
      title: 'May I use GitNexus at work?',
      text: `GitNexus is free for noncommercial purposes only, under the PolyForm Noncommercial licence 1.0.0. For commercial work you need a separate licence from its authors.

This has nothing to do with the licence of BeadSpec. BeadSpec does not contain GitNexus and never installs it without asking. Everything else in BeadSpec works without it. If you are unsure, read the licence or ask your legal department.`,
      keywords: ['license', 'commercial', 'company', 'polyform', 'free', 'legal', 'noncommercial'],
      related: ['gitnexus.what', 'gitnexus.remove'],
      source: { label: 'Licence text', url: GITNEXUS_LICENCE.url },
    },
    {
      id: 'gitnexus.setup',
      kind: 'task',
      title: 'Set up GitNexus for a project',
      text: `1. Open **Code flows**.
2. Install GitNexus there. BeadSpec shows the command first. It needs about 1.9 GB of disk space and Node.js 22.18, or 24.11 and newer.
3. Choose **Index this project**. You can keep working in the meantime.
4. Open the first flow, or a function that you know well.

BeadSpec uses the option \`--index-only\`. Without it, \`gitnexus analyze\` also edits \`AGENTS.md\` and \`CLAUDE.md\` and adds instruction files for agents.`,
      keywords: ['install', 'analyze', 'index', 'begin', 'node'],
      related: ['gitnexus.index', 'gitnexus.licence', 'gitnexus.check-impact'],
      commands: [{ command: 'gitnexus analyze --index-only', does: 'Makes or updates the index.', changes: 'Writes `.gitnexus/` and adds a line to `.git/info/exclude`.' }],
    },
    {
      id: 'gitnexus.check-impact',
      kind: 'task',
      title: 'See what a change would affect',
      text: `1. Open the issue and go to its **Impact** tab.
2. Type the name of the function you want to change and choose **Analyze**. If several have that name, pick one.
3. Read “Used by”, nearest first. Those are the places to test.

In a description, names of functions that are in the index are marked. Point at one to see its callers.`,
      keywords: ['analyze', 'test', 'before changing', 'symbol'],
      related: ['gitnexus.impact', 'gitnexus.limits'],
    },
    {
      id: 'gitnexus.remove',
      kind: 'task',
      title: 'Remove the index or GitNexus',
      text: `Run \`gitnexus clean\` in the project. It shows what it would delete, and \`--force\` deletes it. Your own files stay as they are.

To remove the program, use **Uninstall** in Settings > Tools & Updates.`,
      keywords: ['delete', 'uninstall', 'clean', 'disk space'],
      related: ['gitnexus.index'],
      commands: [
        { command: 'gitnexus clean', does: 'Shows what it would delete.', changes: null },
        { command: 'gitnexus clean --force', does: 'Removes the index.', changes: 'Deletes the index of this project.' },
      ],
    },
    {
      id: 'gitnexus.stale',
      kind: 'error',
      title: 'The index is out of date',
      text: 'New commits were made after the index was built, so results may miss recent changes. Choose **Update index** in the bar above the flows or in the GitNexus button at the top. In our test, updating after one changed file took about 10 seconds.',
      keywords: ['behind', 'commits behind', 'stale', 'update index', 'old'],
      related: ['gitnexus.index'],
    },
    {
      id: 'gitnexus.unreadable',
      kind: 'error',
      title: 'The index cannot be read',
      text: 'This happens when GitNexus was stopped while it wrote, for example `gitnexus serve`. GitNexus itself may still say that the index is up to date. Choose **Rebuild index**. It makes a new index and does not touch your code.',
      keywords: ['ladybugdb unavailable', 'shadow pages', 'corrupted', 'rebuild', 'broken'],
      related: ['gitnexus.index', 'gitnexus.failed'],
      commands: [{ command: 'gitnexus analyze --index-only --force', does: 'Builds the index again.', changes: 'Replaces `.gitnexus/`.' }],
    },
    {
      id: 'gitnexus.failed',
      kind: 'error',
      title: 'Indexing fails or takes too long',
      text: `The setup page shows the reason. The usual ones:

- **Too old.** BeadSpec needs GitNexus 1.6.5 or newer. Update it on the same page.
- **Not enough memory.** Close other programs and try again. In our tests it used up to 1.8 GB for 601 files.
- **Too large.** BeadSpec stops after 30 minutes. List folders that do not matter, such as generated code, in a file \`.gitnexusignore\`. It works like \`.gitignore\`.
- **No Node.js.** GitNexus needs version 22.18, or 24.11 and newer.`,
      keywords: ['heap out of memory', 'did not finish within', 'unknown option', 'timeout', 'too large', 'node', 'enospc'],
      related: ['gitnexus.setup', 'gitnexus.unreadable'],
      commands: [{ command: 'gitnexus doctor', does: 'Shows what works on this computer.', changes: null }],
    },
    {
      id: 'gitnexus.remote',
      kind: 'error',
      title: 'GitNexus with WSL and SSH projects',
      text: `**WSL:** it works. GitNexus has to be installed inside WSL, where the project is, and the setup page does that. A copy in Windows is not used.

**SSH:** it is not available. BeadSpec reads the index on this computer only. Clone the project here to see its flows.`,
      keywords: ['windows', 'linux', 'ubuntu', 'remote', 'server', 'not available for ssh projects'],
      related: ['gitnexus.setup', 'beadspec.projects'],
    },
  ],
  terms: [
    { id: 'index', term: 'Code index', also: ['map', 'graph', 'database'], meaning: 'The map that GitNexus makes of your code. It describes one commit.' },
    { id: 'flow', term: 'Code flow', also: ['process', 'path'], meaning: 'One path through the code, from a first call to a last one.' },
    { id: 'impact', term: 'Impact', also: ['risk', 'callers', 'used by'], meaning: 'The code that depends on a function, directly or through other functions.' },
    { id: 'cluster', term: 'Cluster', also: ['community', 'area'], meaning: 'A group of functions that work closely together. GitNexus finds and names them.' },
    { id: 'symbol', term: 'Symbol', also: ['function', 'class', 'method'], meaning: 'Something in the code that has a name, such as a function or a class.' },
  ],
} as const satisfies ProductHelp
