// What each tool does. The only place for these texts: the Learn page, the help and the user docs
// read them from here. No UI in this folder. Own words, checked against `--help` of the versions
// in TOOLS_CHECKED and BeadSpec+'s code; Ruflo and the agent environments against their source and docs.
import type { ToolFacts } from './types'

export const TOOLS_CHECKED = {
  manager: 'Checked on 26 December 2026 with Beads 1.4.2, OpenSpec 2.4.2 and Gas City 1.5.3. The texts about Ruflo and the agent environments are based on their documentation; those tools were not tried.',
  developer: 'Checked on 26 December 2026 with `bd` 1.4.2, `openspec` 2.4.2, `gc` 1.5.3 and `gitnexus` 1.6.12. The texts about Ruflo 3.88.1 and the agent environments are based on their source and documentation; those tools were not run.',
} as const

/** The makers' own pages. */
export const TOOL_SITES = {
  beads: { label: 'Beads on GitHub', url: 'https://github.com/gastownhall/beads' },
  openspec: { label: 'OpenSpec on GitHub', url: 'https://github.com/Fission-AI/OpenSpec' },
  gasCity: { label: 'Gas City documentation', url: 'https://docs.gascity.com/getting-started/installation' },
  gitnexus: { label: 'GitNexus on GitHub', url: 'https://github.com/abhigyanpatwari/GitNexus' },
  ruflo: { label: 'Ruflo (ruvnet/ruflo) on GitHub', url: 'https://github.com/ruvnet/ruflo' },
} as const

export const TOOLS = [
  {
    id: 'beads',
    name: 'Beads',
    needed: true,
    summary: 'Tracks issues, also called beads. Each is one piece of work: what to do, who has it, what blocks it.',
    stores: {
      manager: 'A database in the project folder. It is the reference for the state of the work.',
      developer: 'A Dolt database (Dolt keeps versions of data, as Git does of files), normally in the project’s `.beads` folder. It is the reference for the state of the work. Git ignores the database; `bd dolt push` sends it to others, once a Dolt remote is set up.',
    },
    changes: {
      manager: 'On the computer: one program. In the project: a folder with the work list. Setting it up can add an entry to the history of the project.',
      developer: 'On the computer: the program `bd`. In the project: the folder `.beads` and entries in `.gitignore`. `bd init` can make a commit, and it starts a Git repository if there is none.',
    },
    site: TOOL_SITES.beads,
    details: {
      use: {
        manager: 'You look up what is in progress, what is stuck and what can start. You add issues, set their priority, and answer the questions that wait for you.',
        developer: 'You look for an issue that nothing blocks (`bd ready`), claim it, comment on it and close it. In BeadSpec+ you do the same with the mouse or the keyboard. Agents use `bd` too.',
      },
      example: {
        manager: 'The calendar of Harbor waits for two issues: refusing double bookings, which is assigned to Maya, and the search, which is not assigned. The next step is to find a person or an agent for the search.',
        developer: '`harbor-9k2.4`, the calendar, waits for `harbor-9k2.2` and `harbor-9k2.3`. When both are closed, `bd ready` lists it. Its status does not have to be changed for that.',
      },
      limits: {
        manager: 'It does not detect when work is finished: the issue has to be closed by a person or an agent. “Closed” means that the work was reported as finished. It may not have been checked.',
        developer: 'It does not detect a commit or a merge: the issue has to be closed by a person or an agent. “Closed” means that the work was reported as finished. It may not have been reviewed.',
      },
      need: 'Yes, for everything about issues. Beads alone is enough to track work.',
      missing: {
        manager: 'Open Settings > Tools & Updates. It shows whether Beads is installed and can install it. Then a developer sets it up in the project once.',
        developer: 'Install it in Settings > Tools & Updates. Then run `bd init` in the project folder. That makes a Git commit; `bd init --stealth --skip-agents` does not.',
      },
    },
  },
  {
    id: 'openspec',
    name: 'OpenSpec',
    needed: false,
    summary: {
      manager: 'Holds written plans: why something changes, what the result must do, and a list of tasks.',
      developer: 'Holds written plans, called changes: why something changes, what the result must do, and a task list.',
    },
    stores: {
      manager: 'Text files in the project folder. They are the reference for what should be built.',
      developer: 'Markdown files in the project’s `openspec` folder, which you commit. Plans are in `openspec/changes/`. The specs in `openspec/specs/` say what the software must do today. They are the reference for what should be built.',
    },
    changes: {
      manager: 'On the computer: one program. Outside BeadSpec+, it sends anonymous usage numbers to its makers unless that is switched off. In the project: a folder for the plans. It can also add instructions for the coding agents that you choose.',
      developer: 'On the computer: the program `openspec`. It sends anonymous usage numbers unless `OPENSPEC_TELEMETRY=0` is set. BeadSpec+ switches them off for every run that it starts. In the project: the folder `openspec`. `openspec init` also adds instruction files for the agents that you choose, which can be in your home folder.',
    },
    site: TOOL_SITES.openspec,
    details: {
      use: {
        manager: 'You read a plan before the work starts, comment on its promises, and later look up what the product is supposed to do.',
        developer: 'You write a change before the code and review it like code. After the work you archive it, and its requirements move into the specs.',
      },
      example: {
        manager: 'The plan “add-berth-reservations” promises that Harbor refuses a reservation that overlaps another one for the same berth. It gives an example: 11:00 to 13:00 is taken, so 10:00 to 12:00 is refused.',
        developer: 'The change `add-berth-reservations` has the requirement “Reject overlapping reservations”. Its scenario says: berth 4 is reserved from 11:00 to 13:00, so a request for 10:00 to 12:00 fails with status 409.',
      },
      limits: {
        manager: 'It does not record who agreed to a plan, and it cannot tell whether the finished work does what the plan says.',
        developer: 'It does not record who agreed, and `openspec validate` checks the form of the files, not your code. It has no link to Beads; BeadSpec+ connects the tasks to the issues.',
      },
      need: {
        manager: 'No. It helps when several people have to agree before the work starts. A small correction does not need a plan.',
        developer: 'No. It helps when people or agents have to agree on behaviour first. A typo does not need a change.',
      },
      missing: {
        manager: 'Open Settings > Tools & Updates to install it. Then a developer sets it up in the project once. The OpenSpec view shows the steps.',
        developer: 'The OpenSpec view shows the steps: install it, then run `openspec init` in the project folder. It asks for which agents it should add instruction files.',
      },
    },
  },
  {
    id: 'agents',
    name: { manager: 'Coding agents (Claude Code, Codex and others)', developer: 'Coding agents (Claude Code, Codex and others)' },
    needed: false,
    summary: {
      manager: 'Write the software. An AI model reads and changes the files of the project and runs programs.',
      developer: 'Write the code. An AI model reads and edits your files and runs commands.',
    },
    stores: {
      manager: 'What they write is in the project folder. Their settings and past conversations are on the computer where they run.',
      developer: 'Code in your repository, plus their own settings and session history, usually in your home folder, such as `~/.claude` or `~/.codex`.',
    },
    details: {
      use: {
        manager: 'A person gives an agent an issue, answers its questions, and checks the result.',
        developer: 'You start one in the project folder and give it an issue, for example “Do harbor-9k2.3”. You answer its questions, read the diff and run the tests.',
      },
      example: {
        manager: 'An agent gets the issue about the reservation search. It reads the issue and the plan, writes the search and says that it is finished. Priya tries it before the issue is closed.',
        developer: 'The agent reads `harbor-9k2.3` with `bd show harbor-9k2.3`, reads the requirement “Search reservations” in the change, writes the endpoint and its tests, and commits.',
      },
      limits: {
        manager: 'When an agent reports that it is finished, the result has not been checked yet. An agent uses your issues and plans only if it is told about them.',
        developer: 'When an agent reports that it is finished, the result has not been checked yet. An agent uses your issues and changes only if its instructions or your message tell it to.',
      },
      need: 'No. People can do all the work themselves. The providers of the AI models charge for their use.',
      missing: {
        manager: 'Ask a developer which agent your team may use, and who pays for it.',
        developer: 'Install one in Settings > Tools & Updates or from its maker, sign in, and start it in the project folder.',
      },
    },
  },
  {
    id: 'gas-city',
    name: 'Gas City',
    needed: false,
    summary: {
      manager: 'Starts several AI workers, gives them issues, and starts them again when they fail.',
      developer: 'Starts several coding agents, gives them beads, and starts them again when they fail.',
    },
    stores: {
      manager: 'Its own settings, in a folder called a city. Its messages are kept in Beads. The issues stay in the list of each project.',
      developer: 'Its configuration, in a folder of its own called a city. Messages, sessions and groups of issues (convoys) are entries in Beads. Each project in the city, called a rig, keeps its own list of issues.',
    },
    changes: {
      manager: 'On the computer: some programs, a folder for the city, and a background service that starts with the computer. In the project: a work list if there is none, and changed project files.',
      developer: 'On the computer: the program `gc` and the programs it needs, a folder for the city, and a background service that starts with the computer. The tab Computer of the Gas City view removes the service. In the project: `gc rig add` sets up Beads, edits `.gitignore` and may make a commit.',
    },
    site: TOOL_SITES.gasCity,
    details: {
      use: {
        manager: 'You look at which agents work, which are stuck, and which wait for an answer from you. Developers hand out the work.',
        developer: 'You hand an issue to an agent with `gc sling`, watch the agents in the Gas City view, and answer their mail.',
      },
      example: {
        manager: 'In the sample, the agent coder-1 works on “Show the berth number in the reservation email”. The agent called mayor has sent you a question: email or text message for skippers?',
        developer: 'In the sample, the agent `harbor/coder-1` has the issue `harbor-t1a`. Another agent, `mayor`, has sent you mail: “Email or text message for skippers?”. `gc mail inbox` lists that mail.',
      },
      limits: {
        manager: 'It does not check the result unless your team sets up a review step. Gas City has no built-in spending limit; BeadSpec+ adds an optional daily spend cap with auto-suspend while open, and you should still set a hard limit with the provider of the AI model.',
        developer: 'It has no link to OpenSpec. It reviews work only if you choose a workflow (formula) with a review step. Gas City has no built-in spending limit; BeadSpec+ adds an optional daily spend cap with auto-suspend while open, and you should still set a hard limit with your model provider.',
      },
      need: {
        manager: 'No. It is not needed for one agent that is started by hand. It needs Beads.',
        developer: 'No. It is not needed for one agent that you start yourself. It needs Beads.',
      },
      missing: {
        manager: 'Agree on a budget and on what agents may do. Then a developer sets it up; the Gas City view shows the steps.',
        developer: 'Install it in Settings > Tools & Updates. Then follow the steps in the Gas City view: a form creates a city, and the tab Rigs of the city adds your project.',
      },
    },
  },
  {
    id: 'gitnexus',
    name: 'GitNexus',
    developerOnly: true,
    needed: false,
    summary: 'Reads the code and maps what calls what, so that you can see what a change may affect.',
    stores: 'An index, the map of your code, in the project’s `.gitnexus` folder. It also holds copies of your source text, and Git ignores it. It describes one commit and is out of date after new ones, until you update it.',
    changes: 'On the computer: the program `gitnexus`, about 1.9 GB. In the project: the folder `.gitnexus`, which Git ignores. Your own files are not changed.',
    site: TOOL_SITES.gitnexus,
    details: {
      use: 'Before you change a function, you look at the **Impact** tab of the issue to see what calls it. In **Code flows** you follow a path through code that you do not know.',
      example: 'For `createReservation`, Impact lists `handlePost` and `importSpreadsheet` as direct callers. The import is easy to forget, so you test it as well.',
      limits: '“No callers” means that GitNexus found none. It does not prove that the code is unused. BeadSpec+ does not update the index automatically.',
      need: 'No. Everything except Impact and Code flows works without it. It is free for noncommercial use only.',
      missing: 'Read the licence first. Then open **Code flows**: BeadSpec+ installs GitNexus there and makes the index with `gitnexus analyze --index-only`.',
    },
  },
  {
    id: 'ruflo',
    name: 'Ruflo',
    needed: false,
    summary: 'Keeps notes that agents save for later sessions (ruvnet/ruflo, formerly Claude Flow).',
    stores: {
      manager: 'A database of its own on the computer where the agent works.',
      developer: 'A database of its own, by default `.swarm/memory.db` in the project where the command ran. BeadSpec+’s Memory view shows the notes of the open project.',
    },
    changes: {
      manager: 'On the computer: one program. In the project: a small database, once an agent has saved a note.',
      developer: 'On the computer: the program `ruflo`. In the project: the folder `.swarm`, once a note is saved. Only `ruflo init` adds many more files, among them `CLAUDE.md`. BeadSpec+ does not need it.',
    },
    site: TOOL_SITES.ruflo,
    details: {
      use: {
        manager: 'It is used by agents. If you wonder why an agent did something, the Memory view may have a note about it.',
        developer: 'Agents save a note at the end of a session and search the notes in the next one. You read them in the Memory view.',
      },
      example: {
        manager: 'An agent notes that the tide table import failed because the last line of a file had no line ending. The next agent finds this note and does not have to search for the cause again.',
        developer: 'While it works on `harbor-4fd`, an agent stores: “The importer drops the last row if the file has no final newline.” The next session finds the note with `ruflo memory search`.',
      },
      limits: {
        manager: 'Notes are separate from issues, plans and Gas City. A note that is no longer true is not corrected automatically.',
        developer: 'A note changes nothing in Beads, OpenSpec or Gas City, and is not corrected automatically when it is no longer true. Decisions belong in the issue or the change.',
      },
      need: {
        manager: 'No. It is completely optional and independent of Gas City: neither tool needs the other. Other tools share the name Ruflo; BeadSpec+ uses ruvnet/ruflo (formerly Claude Flow), or a compatible shared memory provider set in Settings. It is useful only if your agents already work with it.',
        developer: 'No. It is completely optional and independent of Gas City: Gas City does not use or depend on Ruflo. Other tools share the name Ruflo; BeadSpec+ uses `ruvnet/ruflo` (or `claude-flow`), and Settings > Binary Paths > ruflo accepts any compatible memory CLI or adapter script. BeadSpec+ uses only its notes, saved sessions and reviews.',
      },
      missing: {
        manager: 'You do not have to do anything: everything else works. If your agents should keep notes, ask a developer. The Memory view shows the steps.',
        developer: 'You do not have to do anything: everything else works. If you want it, the Memory view shows the steps. You can also hide that view.',
      },
    },
  },
  {
    id: 'cass',
    name: 'CASS',
    needed: false,
    summary: 'A search in the past sessions of all coding agents on a computer.',
    stores: {
      manager: 'An index of the sessions, on the same computer. The sessions themselves stay with the agents.',
      developer: 'An index of the sessions, in its own folder on the same computer. The sessions themselves stay with the agents.',
    },
    changes: 'It reads the sessions of all supported agents, from every project, and builds an index that can become large. Sessions can contain private texts and secrets. It does not change projects or sessions.',
    site: { label: 'cass-tool.com', url: 'https://cass-tool.com/' },
    details: {
      use: {
        manager: 'You search for words, for example to find out why something was decided. Issues and plans show the sessions that name them.',
        developer: 'You search for an error message, a file or an issue ID, and read the part of the session around it. Issues and plans show the sessions that name them.',
      },
      example: 'The harbour office asks why two reservations may touch. The session in which an agent tried the stricter rule has the answer.',
      limits: 'It finds only sessions that are on the same computer and that it has already read. Its licence gives OpenAI, Anthropic and those acting for them no right to use it.',
      need: 'No. It helps when several agents are used, or when their history is long.',
      missing: {
        manager: 'You do not have to do anything: everything else works. The search is off at first. If you want it, a guide in Settings, under Coding agents, explains it.',
        developer: 'You do not have to do anything: everything else works. If you want it, switch on **Search past sessions** in Settings > Coding agents. A guide explains the licence first.',
      },
    },
  },
  {
    id: 'trackers',
    name: 'Linear, Jira, GitHub and GitLab',
    needed: false,
    summary: 'The team tracks its issues there, outside Beads.',
    stores: {
      manager: 'Their own servers. Beads can keep copies of their issues, and each copy is linked to its original.',
      developer: 'Their own servers. `bd` can copy issues in both directions. Each copy in Beads names its original in the field `external_ref`.',
    },
    changes: 'Nothing is installed, and nothing changes in the project or in the tracker. BeadSpec+ keeps the address and the token on this computer.',
    details: {
      use: {
        manager: 'Colleagues who do not use BeadSpec+ continue to work there. A developer copies the issues between the tracker and Beads.',
        developer: 'Colleagues who do not use Beads continue to work there. You copy issues with `bd linear sync`, `bd jira sync`, `bd github sync` or `bd gitlab sync`.',
      },
      example: {
        manager: 'The harbour office reports a problem in Jira. After the next copy, it is also an issue in Beads, where an agent or a developer can take it.',
        developer: 'The harbour office reports a problem in Jira. You run `bd jira sync --pull`, and the issue is in Beads. After the work is closed, `bd jira sync --push` updates Jira.',
      },
      limits: {
        manager: 'Nothing is copied automatically. If both sides were changed, Beads normally keeps the newer version. BeadSpec+ reads by default and syncs changes only after showing a preview and asking you to confirm.',
        developer: 'Issues are copied only when synced. If both sides changed, `bd` keeps the newer version by default. BeadSpec+ reads by default to compare title, status and priority, and runs a tracker sync (pull, push, or two-way) only after showing a `--dry-run` preview and asking you to confirm.',
      },
      need: 'No. If you use both, agree on one place where changes are made.',
      missing: {
        manager: 'BeadSpec+ works without them. If part of your team works there, switch on Issue tracker in Settings, under Task source, and ask a developer to copy the issues.',
        developer: 'BeadSpec+ works without them. To copy issues, start with `bd jira --help` or the same for your tracker, and try `bd jira sync --dry-run` first. To compare both sides, switch on **Issue tracker** in Settings > Task source.',
      },
    },
  },
  {
    id: 'environments',
    name: 'T3 Code, Paseo, Herdr, Rex, Paradev, OpenChamber and Orca',
    needed: false,
    summary: 'A place to run and watch coding agents.',
    stores: {
      manager: 'The conversations or windows of your agents. Issues and plans stay in the project.',
      developer: 'Their own sessions. Issues and plans stay in the project.',
    },
    details: {
      use: {
        manager: 'Developers keep several agents open there, and see which ones are busy.',
        developer: 'You keep several agents open and switch between them. Each agent reaches your issues as it does in any terminal, with `bd` or BeadSpec+’s MCP server.',
      },
      example: {
        manager: 'Maya has two agents open side by side. One writes the reservation search, the other repairs the tide table import. In BeadSpec+ you see both issues in progress.',
        developer: 'One agent works on `harbor-9k2.3`, another on `harbor-4fd`. BeadSpec+ next to it shows both issues in progress once the agents have claimed them.',
      },
      limits: {
        manager: '“Idle” there means that an agent is waiting. Its issue may not be finished.',
        developer: 'Without add-ons they do not show your issues or plans. “Idle” there means that an agent is waiting. Its issue may not be finished.',
      },
      need: {
        manager: 'No. Agents run without them, and BeadSpec+ needs none of them.',
        developer: 'No. Agents also run in a normal terminal, and BeadSpec+ needs none of them.',
      },
      missing: 'BeadSpec+ works without them. They can help if you often have several agents open.',
    },
  },
  {
    id: 'beadspec',
    name: 'BeadSpec+',
    needed: true,
    summary: 'This app. It shows the data of all these tools in one window, and lets you edit issues.',
    stores: {
      manager: 'Mainly its settings, and the marks and comments you make when you review a plan. They stay on your computer. The work itself stays in the other tools.',
      developer: 'Mainly its settings, unsaved text, and the marks and comments you make when you review a change. They stay on your computer. The work itself stays in the other tools.',
    },
    details: {
      use: {
        manager: 'You open Progress to see how far the plans are, and the list of decisions to see what waits for you.',
        developer: 'You find work in **Ready**, read the issue next to its plan and its commits, and keep an eye on what agents do.',
      },
      example: {
        manager: 'Progress shows that 1 of the 6 issues for berth reservations is closed. It also shows which one is stuck.',
        developer: 'The page of `harbor-9k2.2` shows its description, what it blocks, its history and the commits that name it.',
      },
      limits: {
        manager: 'It does not do the work or make decisions. If the data in one of the tools is wrong or out of date, it is also wrong or out of date in BeadSpec+.',
        developer: 'It does not run coding agents automatically, and it does not commit, push or merge your code. If the data in one of the tools is out of date, BeadSpec+ shows old data.',
      },
      need: 'No. Every tool here works without BeadSpec+. With it, you do not have to open each of them separately.',
      missing: 'If you read this in the app, it is already installed.',
    },
  },
  {
    id: 'mcp',
    name: { manager: 'BeadSpec+’s connection for agents', developer: 'BeadSpec+’s MCP server' },
    needed: false,
    summary: {
      manager: 'Gives coding agents the same issues and plans that you see in BeadSpec+.',
      developer: 'Gives coding agents the same issues and changes that you see in BeadSpec+. The program is `beadspec-mcp`.',
    },
    stores: 'No data of its own. What an agent changes with it is stored in Beads.',
    details: {
      use: {
        manager: 'A developer sets it up once for each agent. After that, the agent can look up issues and plans, and write comments that you see.',
        developer: 'You add it once to the settings of your agent. MCP is a common way for agents to use other programs. The agent starts the server when needed; the BeadSpec+ window does not have to be open.',
      },
      example: {
        manager: 'You ask an agent “What can start now in Harbor?”. It looks at the same list as you and names the reservation search.',
        developer: 'You ask “What can I start on?”. The agent calls `issue_ready` and names `harbor-9k2.3`, with the reason: its blocker is closed.',
      },
      limits: {
        manager: 'It cannot delete anything, change the text of a plan or start agents.',
        developer: 'It has no tool that deletes something, edits OpenSpec files or starts agents. With `--read-only` it changes nothing.',
      },
      need: {
        manager: 'No. Agents can also work with Beads and OpenSpec directly.',
        developer: 'No. An agent with a terminal can run `bd` and `openspec` directly.',
      },
      missing: {
        manager: 'Ask a developer to set it up, in Settings under Coding agents.',
        developer: 'Open **Settings > Coding agents**. BeadSpec+ shows what it would write to the settings of your agent, and writes it when you agree.',
      },
    },
  },
] as const satisfies readonly ToolFacts[]
