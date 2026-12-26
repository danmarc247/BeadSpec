<!-- Made from src/lib/toolFacts/. Change it there, then run: bunx vitest run src/lib/toolFacts -u -->

# What each tool does and how they work together

BeadSpec+ shows the data of separate tools in one window and runs their commands for you. Each tool keeps its own data and works without BeadSpec+. You don’t need all of them: Beads, the list of work, is enough to start. Add OpenSpec for written plans, and Gas City to have several coding agents running at once.

The same page is in BeadSpec+ under **Learn**, where project managers get their own wording.

## What each tool does

| Tool | What it does | What it stores, and where |
|---|---|---|
| Beads | Tracks issues, also called beads. Each is one piece of work: what to do, who has it, what blocks it. | A Dolt database (Dolt keeps versions of data, as Git does of files), normally in the project’s `.beads` folder. It is the reference for the state of the work. Git ignores the database; `bd dolt push` sends it to others, once a Dolt remote is set up. |
| OpenSpec | Holds written plans, called changes: why something changes, what the result must do, and a task list. | Markdown files in the project’s `openspec` folder, which you commit. Plans are in `openspec/changes/`. The specs in `openspec/specs/` say what the software must do today. They are the reference for what should be built. |
| Coding agents (Claude Code, Codex and others) | Write the code. An AI model reads and edits your files and runs commands. | Code in your repository, plus their own settings and session history, usually in your home folder, such as `~/.claude` or `~/.codex`. |
| Gas City | Starts several coding agents, gives them beads, and starts them again when they fail. | Its configuration, in a folder of its own called a city. Messages, sessions and groups of issues (convoys) are entries in Beads. Each project in the city, called a rig, keeps its own list of issues. |
| GitNexus | Reads the code and maps what calls what, so that you can see what a change may affect. | An index, the map of your code, in the project’s `.gitnexus` folder. It also holds copies of your source text, and Git ignores it. It describes one commit and is out of date after new ones, until you update it. |
| Ruflo | Keeps notes that agents save for later sessions (ruvnet/ruflo, formerly Claude Flow). | A database of its own, by default `.swarm/memory.db` in the project where the command ran. BeadSpec+’s Memory view shows the notes of the open project. |
| CASS | A search in the past sessions of all coding agents on a computer. | An index of the sessions, in its own folder on the same computer. The sessions themselves stay with the agents. |
| Linear, Jira, GitHub and GitLab | The team tracks its issues there, outside Beads. | Their own servers. `bd` can copy issues in both directions. Each copy in Beads names its original in the field `external_ref`. |
| T3 Code, Paseo, Herdr, Rex, Paradev, OpenChamber and Orca | A place to run and watch coding agents. | Their own sessions. Issues and plans stay in the project. |
| BeadSpec+ | This app. It shows the data of all these tools in one window, and lets you edit issues. | Mainly its settings, unsaved text, and the marks and comments you make when you review a change. They stay on your computer. The work itself stays in the other tools. |
| BeadSpec+’s MCP server | Gives coding agents the same issues and changes that you see in BeadSpec+. The program is `beadspec-mcp`. | No data of its own. What an agent changes with it is stored in Beads. |

### Beads

You look for an issue that nothing blocks (`bd ready`), claim it, comment on it and close it. In BeadSpec+ you do the same with the mouse or the keyboard. Agents use `bd` too.

- **Example:** `harbor-9k2.4`, the calendar, waits for `harbor-9k2.2` and `harbor-9k2.3`. When both are closed, `bd ready` lists it. Its status does not have to be changed for that.
- **What it does not do:** It does not detect a commit or a merge: the issue has to be closed by a person or an agent. “Closed” means that the work was reported as finished. It may not have been reviewed.
- **What it changes:** On the computer: the program `bd`. In the project: the folder `.beads` and entries in `.gitignore`. `bd init` can make a commit, and it starts a Git repository if there is none.
- **Do you need it?** Yes, for everything about issues. Beads alone is enough to track work.
- **If it is missing:** Install it in Settings > Tools & Updates. Then run `bd init` in the project folder. That makes a Git commit; `bd init --stealth --skip-agents` does not.
- **Website:** [Beads on GitHub](https://github.com/gastownhall/beads)

### OpenSpec

You write a change before the code and review it like code. After the work you archive it, and its requirements move into the specs.

- **Example:** The change `add-berth-reservations` has the requirement “Reject overlapping reservations”. Its scenario says: berth 4 is reserved from 11:00 to 13:00, so a request for 10:00 to 12:00 fails with status 409.
- **What it does not do:** It does not record who agreed, and `openspec validate` checks the form of the files, not your code. It has no link to Beads; BeadSpec+ connects the tasks to the issues.
- **What it changes:** On the computer: the program `openspec`. It sends anonymous usage numbers unless `OPENSPEC_TELEMETRY=0` is set. BeadSpec+ switches them off for every run that it starts. In the project: the folder `openspec`. `openspec init` also adds instruction files for the agents that you choose, which can be in your home folder.
- **Do you need it?** No. It helps when people or agents have to agree on behaviour first. A typo does not need a change.
- **If it is missing:** The OpenSpec view shows the steps: install it, then run `openspec init` in the project folder. It asks for which agents it should add instruction files.
- **Website:** [OpenSpec on GitHub](https://github.com/Fission-AI/OpenSpec)

### Coding agents (Claude Code, Codex and others)

You start one in the project folder and give it an issue, for example “Do harbor-9k2.3”. You answer its questions, read the diff and run the tests.

- **Example:** The agent reads `harbor-9k2.3` with `bd show harbor-9k2.3`, reads the requirement “Search reservations” in the change, writes the endpoint and its tests, and commits.
- **What it does not do:** When an agent reports that it is finished, the result has not been checked yet. An agent uses your issues and changes only if its instructions or your message tell it to.
- **Do you need it?** No. People can do all the work themselves. The providers of the AI models charge for their use.
- **If it is missing:** Install one in Settings > Tools & Updates or from its maker, sign in, and start it in the project folder.

### Gas City

You hand an issue to an agent with `gc sling`, watch the agents in the Gas City view, and answer their mail.

- **Example:** In the sample, the agent `harbor/coder-1` has the issue `harbor-t1a`. Another agent, `mayor`, has sent you mail: “Email or text message for skippers?”. `gc mail inbox` lists that mail.
- **What it does not do:** It has no link to OpenSpec. It reviews work only if you choose a workflow (formula) with a review step. Gas City has no built-in spending limit; BeadSpec+ adds an optional daily spend cap with auto-suspend while open, and you should still set a hard limit with your model provider.
- **What it changes:** On the computer: the program `gc` and the programs it needs, a folder for the city, and a background service that starts with the computer. The tab Computer of the Gas City view removes the service. In the project: `gc rig add` sets up Beads, edits `.gitignore` and may make a commit.
- **Do you need it?** No. It is not needed for one agent that you start yourself. It needs Beads.
- **If it is missing:** Install it in Settings > Tools & Updates. Then follow the steps in the Gas City view: a form creates a city, and the tab Rigs of the city adds your project.
- **Website:** [Gas City documentation](https://docs.gascity.com/getting-started/installation)

### GitNexus

Before you change a function, you look at the **Impact** tab of the issue to see what calls it. In **Code flows** you follow a path through code that you do not know.

- **Example:** For `createReservation`, Impact lists `handlePost` and `importSpreadsheet` as direct callers. The import is easy to forget, so you test it as well.
- **What it does not do:** “No callers” means that GitNexus found none. It does not prove that the code is unused. BeadSpec+ does not update the index automatically.
- **What it changes:** On the computer: the program `gitnexus`, about 1.9 GB. In the project: the folder `.gitnexus`, which Git ignores. Your own files are not changed.
- **Do you need it?** No. Everything except Impact and Code flows works without it. It is free for noncommercial use only.
- **If it is missing:** Read the licence first. Then open **Code flows**: BeadSpec+ installs GitNexus there and makes the index with `gitnexus analyze --index-only`.
- **Website:** [GitNexus on GitHub](https://github.com/abhigyanpatwari/GitNexus)

### Ruflo

Agents save a note at the end of a session and search the notes in the next one. You read them in the Memory view.

- **Example:** While it works on `harbor-4fd`, an agent stores: “The importer drops the last row if the file has no final newline.” The next session finds the note with `ruflo memory search`.
- **What it does not do:** A note changes nothing in Beads, OpenSpec or Gas City, and is not corrected automatically when it is no longer true. Decisions belong in the issue or the change.
- **What it changes:** On the computer: the program `ruflo`. In the project: the folder `.swarm`, once a note is saved. Only `ruflo init` adds many more files, among them `CLAUDE.md`. BeadSpec+ does not need it.
- **Do you need it?** No. It is completely optional and independent of Gas City: Gas City does not use or depend on Ruflo. Other tools share the name Ruflo; BeadSpec+ uses `ruvnet/ruflo` (or `claude-flow`), and Settings > Binary Paths > ruflo accepts any compatible memory CLI or adapter script. BeadSpec+ uses only its notes, saved sessions and reviews.
- **If it is missing:** You do not have to do anything: everything else works. If you want it, the Memory view shows the steps. You can also hide that view.
- **Website:** [Ruflo (ruvnet/ruflo) on GitHub](https://github.com/ruvnet/ruflo)

### CASS

You search for an error message, a file or an issue ID, and read the part of the session around it. Issues and plans show the sessions that name them.

- **Example:** The harbour office asks why two reservations may touch. The session in which an agent tried the stricter rule has the answer.
- **What it does not do:** It finds only sessions that are on the same computer and that it has already read. Its licence gives OpenAI, Anthropic and those acting for them no right to use it.
- **What it changes:** It reads the sessions of all supported agents, from every project, and builds an index that can become large. Sessions can contain private texts and secrets. It does not change projects or sessions.
- **Do you need it?** No. It helps when several agents are used, or when their history is long.
- **If it is missing:** You do not have to do anything: everything else works. If you want it, switch on **Search past sessions** in Settings > Coding agents. A guide explains the licence first.
- **Website:** [cass-tool.com](https://cass-tool.com/)

### Linear, Jira, GitHub and GitLab

Colleagues who do not use Beads continue to work there. You copy issues with `bd linear sync`, `bd jira sync`, `bd github sync` or `bd gitlab sync`.

- **Example:** The harbour office reports a problem in Jira. You run `bd jira sync --pull`, and the issue is in Beads. After the work is closed, `bd jira sync --push` updates Jira.
- **What it does not do:** Issues are copied only when synced. If both sides changed, `bd` keeps the newer version by default. BeadSpec+ reads by default to compare title, status and priority, and runs a tracker sync (pull, push, or two-way) only after showing a `--dry-run` preview and asking you to confirm.
- **What it changes:** Nothing is installed, and nothing changes in the project or in the tracker. BeadSpec+ keeps the address and the token on this computer.
- **Do you need it?** No. If you use both, agree on one place where changes are made.
- **If it is missing:** BeadSpec+ works without them. To copy issues, start with `bd jira --help` or the same for your tracker, and try `bd jira sync --dry-run` first. To compare both sides, switch on **Issue tracker** in Settings > Task source.

### T3 Code, Paseo, Herdr, Rex, Paradev, OpenChamber and Orca

You keep several agents open and switch between them. Each agent reaches your issues as it does in any terminal, with `bd` or BeadSpec+’s MCP server.

- **Example:** One agent works on `harbor-9k2.3`, another on `harbor-4fd`. BeadSpec+ next to it shows both issues in progress once the agents have claimed them.
- **What it does not do:** Without add-ons they do not show your issues or plans. “Idle” there means that an agent is waiting. Its issue may not be finished.
- **Do you need it?** No. Agents also run in a normal terminal, and BeadSpec+ needs none of them.
- **If it is missing:** BeadSpec+ works without them. They can help if you often have several agents open.

### BeadSpec+

You find work in **Ready**, read the issue next to its plan and its commits, and keep an eye on what agents do.

- **Example:** The page of `harbor-9k2.2` shows its description, what it blocks, its history and the commits that name it.
- **What it does not do:** It does not run coding agents automatically, and it does not commit, push or merge your code. If the data in one of the tools is out of date, BeadSpec+ shows old data.
- **Do you need it?** No. Every tool here works without BeadSpec+. With it, you do not have to open each of them separately.
- **If it is missing:** If you read this in the app, it is already installed.

### BeadSpec+’s MCP server

You add it once to the settings of your agent. MCP is a common way for agents to use other programs. The agent starts the server when needed; the BeadSpec+ window does not have to be open.

- **Example:** You ask “What can I start on?”. The agent calls `issue_ready` and names `harbor-9k2.3`, with the reason: its blocker is closed.
- **What it does not do:** It has no tool that deletes something, edits OpenSpec files or starts agents. With `--read-only` it changes nothing.
- **Do you need it?** No. An agent with a terminal can run `bd` and `openspec` directly.
- **If it is missing:** Open **Settings > Coding agents**. BeadSpec+ shows what it would write to the settings of your agent, and writes it when you agree.

## How they work together

Harbor is an invented app for a harbour office. Clerks sometimes promise the same berth to two boats. The server should refuse the second reservation.

### Only Beads

For one person or a small team, when a short description is enough to start. People and coding agents take issues, do the work and close the issues.

| Step | What happens | Where to check | What is copied or linked |
|---|---|---|---|
| 1. Write an issue | You create the issue “Reject overlapping reservations” in BeadSpec+ or with `bd create`, and describe when a reservation must be refused. Beads gives it an ID, here `harbor-7fq`. | Beads. What was agreed is recorded only in the description of the issue. | Nothing, because only one tool is used so far. |
| 2. Take the issue | Maya claims `harbor-7fq` in BeadSpec+ or with `bd update harbor-7fq --claim`. That sets the assignee and the status in one step. She writes the code herself or tells a coding agent to. | Beads, for who has the issue. | Nothing. People and agents read the same database, with `bd` or BeadSpec+’s MCP server. |
| 3. Write the code | The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings (harbor-7fq)`. | The code in Git, for what the software does now. The GitNexus index is made from it and can be out of date. | BeadSpec+ finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change. |
| 4. Check and close | The diff is reviewed, the tests are run and `harbor-7fq` is closed. Issues that waited for it become ready. | Beads, for the state of the work. This setup ends here. | Nothing. Later, the closed issue and its comments are the only record of why this rule exists. |

### Beads and OpenSpec

When people have to agree on what the software should do before the work starts. People and coding agents read the plan, take issues, do the work and close the issues.

| Step | What happens | Where to check | What is copied or linked |
|---|---|---|---|
| 1. Write the plan | You write an OpenSpec change. It has the requirement “The system SHALL reject a reservation that overlaps another reservation for the same berth”, and task 1.2 in `tasks.md`. | OpenSpec, for what the software should do. | Nothing. Beads has no link to the plan yet. |
| 2. Agree on it | The change is reviewed, for example in a pull request. In BeadSpec+ you can mark each requirement as accepted, to keep track of your own review. | None of these tools records an approval. A merged pull request can serve as one. | Nothing. Accepted marks stay in BeadSpec+’s data folder on your computer and are not visible to OpenSpec or your colleagues. |
| 3. Turn tasks into issues | With **Import to Beads**, BeadSpec+ creates an epic (one issue that holds the whole change together) and one issue for each open numbered task. Task 1.2 becomes `harbor-9k2.2`. A preview shows what will be created. There you can leave out tasks and set which issue waits for which. You can change that later, with **Add a field** in the issue or with `bd dep add`. | From here on Beads, for who does it and how far it is. OpenSpec still holds what was agreed. | The task text is copied once, as the title. The label `openspec:<change>` links the issue to its change. |
| 4. Take the issue | Maya claims `harbor-9k2.2` in BeadSpec+ or with `bd update harbor-9k2.2 --claim`. That sets the assignee and the status in one step. She writes the code herself or tells a coding agent to. | Beads, for who has the issue. | Nothing. People and agents read the same database, with `bd` or BeadSpec+’s MCP server. |
| 5. Write the code | The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings (harbor-9k2.2)`. | The code in Git, for what the software does now. The GitNexus index is made from it and can be out of date. | BeadSpec+ finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change. |
| 6. Check and close | The result is compared with the requirement, the diff is reviewed and the tests are run. Then `harbor-9k2.2` is closed. An agent may close its own issue before the work has been reviewed. | Beads, for the state of the work. | BeadSpec+ ticks task 1.2 in `tasks.md` while the project is open in it. This works in one direction only, and not for projects that you open over SSH. |
| 7. Archive the change | When all tasks are done, you choose **Preview archive** and then archive, or run `openspec archive <change>`. You commit the changed files. | OpenSpec, for what the software should do from now on. The closed issues stay in Beads. | OpenSpec merges the requirements into `openspec/specs/` and moves the change to `openspec/changes/archive/`. |

### With Gas City

When several agents should take issues without a person starting each one. An issue is handed to Gas City. It starts an agent, which does the work and closes the issue. People check the result.

| Step | What happens | Where to check | What is copied or linked |
|---|---|---|---|
| 1. Write the plan | You write an OpenSpec change. It has the requirement “The system SHALL reject a reservation that overlaps another reservation for the same berth”, and task 1.2 in `tasks.md`. | OpenSpec, for what the software should do. | Nothing. Beads has no link to the plan yet. |
| 2. Agree on it | The change is reviewed, for example in a pull request. In BeadSpec+ you can mark each requirement as accepted, to keep track of your own review. | None of these tools records an approval. A merged pull request can serve as one. | Nothing. Accepted marks stay in BeadSpec+’s data folder on your computer and are not visible to OpenSpec or your colleagues. |
| 3. Turn tasks into issues | With **Import to Beads**, BeadSpec+ creates an epic (one issue that holds the whole change together) and one issue for each open numbered task. Task 1.2 becomes `harbor-9k2.2`. A preview shows what will be created. There you can leave out tasks and set which issue waits for which. You can change that later, with **Add a field** in the issue or with `bd dep add`. | From here on Beads, for who does it and how far it is. OpenSpec still holds what was agreed. | The task text is copied once, as the title. The label `openspec:<change>` links the issue to its change. |
| 4. Hand it to an agent | You run `gc sling <agent> harbor-9k2.2`. Gas City starts a session if none is free, and the agent claims the issue. If it has a question, it sends mail to `human`, which means you, and may wait for the answer. | Beads, for who has the issue. If the agent stops, the issue is still there for another one. | The issue is not copied. Gas City adds a convoy, an entry in Beads that points to the issue and counts what is closed. |
| 5. Write the code | The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings (harbor-9k2.2)`. | The code in Git, for what the software does now. The GitNexus index is made from it and can be out of date. | BeadSpec+ finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change. |
| 6. Check and close | The result is compared with the requirement, the diff is reviewed and the tests are run. Then `harbor-9k2.2` is closed. An agent may close its own issue before the work has been reviewed. | Beads, for the state of the work. | BeadSpec+ ticks task 1.2 in `tasks.md` while the project is open in it. This works in one direction only, and not for projects that you open over SSH. |
| 7. Archive the change | When all tasks are done, you choose **Preview archive** and then archive, or run `openspec archive <change>`. You commit the changed files. | OpenSpec, for what the software should do from now on. The closed issues stay in Beads. | OpenSpec merges the requirements into `openspec/specs/` and moves the change to `openspec/changes/archive/`. |

## What does not happen automatically

**A merge does not close its issue.** BeadSpec+ shows commits and pull requests that name the issue, and does not change its status. `bd orphans` lists open issues that a commit message mentions.

**Tasks are ticked in one direction only.** Closing an issue ticks its task. Ticking a line in `tasks.md` closes no issue, and reopening an issue does not remove the tick. BeadSpec+ shows ticked tasks whose issue is still open. Without BeadSpec+, nothing is ticked, because OpenSpec and Beads are not connected.

**A changed plan does not change its issues.** Import copies the text once. If you reword a task later, its issue keeps the old title. Importing again lists the texts that differ, and renames an issue only if you choose that.

**“Valid”, “complete” and “closed” do not mean approved.** `openspec validate` checks the form of the files. “Complete” counts ticks. “Closed” means that the work was reported as finished. Your tests are not run for any of them.

**`git push` does not send the issues.** The Beads database is not in Git. Others get your issues with `bd dolt push` and `bd dolt pull`. Plans are in Git, so a colleague can have the plan without its issues.

**Worktrees share the issues, but not the plans.** All worktrees of a repository use one Beads database. The files in `openspec/` belong to the branch. BeadSpec+ ticks `tasks.md` in the folder that you opened, so the tick is missing in other branches until you merge.

**Copies in Jira or Linear can be out of date.** Nothing is copied between two runs of `bd jira sync`. If both sides changed, the newer version is kept and the other edit can be lost. `--dry-run` shows what would happen.

**The GitNexus index can be out of date.** After new commits, Impact can miss a caller. BeadSpec+ shows when the index is out of date. You have to update it yourself.

**Agents can cost money while they are not watched.** Gas City can start work by a schedule (an order). An agent that waits for an answer makes no progress. Look at **Needs you** in the Gas City view, and use `gc suspend` to pause a city.

Checked on 23 December 2026 with `bd` 1.4.1, `openspec` 2.4.2, `gc` 1.5.3 and `gitnexus` 1.6.12. The texts about Ruflo 3.88.1 and the agent environments are based on their source and documentation; those tools were not run.
