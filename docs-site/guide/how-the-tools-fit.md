<!-- Made from src/lib/toolFacts/. Change it there, then run: bunx vitest run src/lib/toolFacts -u -->

# What each tool does and how they work together

BeadSpec shows the data of separate tools in one window and runs their commands for you. Each tool keeps its own data and works without BeadSpec. You don’t need everything: Beads, the list of work, is enough to start. Add OpenSpec for written plans, and Gas City to have several coding agents running at once.

The same page is in BeadSpec under **Learn**, where project managers get their own wording.

## What each tool does

| Tool | What it does | What it stores, and where |
|---|---|---|
| Beads | Tracks issues, also called beads. Each is one piece of work: what to do, who has it, what blocks it. | A Dolt database (Dolt keeps versions of data, as Git does of files), normally in the project’s `.beads` folder. It is the truth about the state of the work. Git ignores the database; `bd dolt push` sends it to others, once a Dolt remote is set up. |
| OpenSpec | Holds written plans, called changes: why something changes, what the result must do, and a task list. | Markdown files in the project’s `openspec` folder, which you commit. Plans are in `openspec/changes/`. The specs in `openspec/specs/` say what the software must do today. They are the truth about what should be built. |
| Coding agents (Claude Code, Codex and others) | Write the code. An AI model reads and edits your files and runs commands. | Code in your repository, plus their own settings and session history, usually in your home folder, such as `~/.claude` or `~/.codex`. |
| Gas City | Starts several coding agents, gives them beads, and starts them again when they fail. | Its configuration, in a folder of its own called a city. Messages, sessions and groups of issues (convoys) are entries in Beads. Each project in the city, called a rig, keeps its own list of issues. |
| GitNexus | Reads the code and maps what calls what, so that you can see what a change may affect. | An index, the map of your code, in the project’s `.gitnexus` folder. It also holds copies of your source text, and Git ignores it. It describes one commit and is out of date after new ones, until you update it. |
| Ruflo | Keeps notes that agents save for later sessions. | A database of its own, by default `.swarm/memory.db` in the project where the command ran. BeadSpec’s Memory view shows the notes of the open project. |
| Linear, Jira, GitHub and GitLab | Hold issues that the team tracks elsewhere. | Their own servers. `bd` can copy issues in both directions. Each copy in Beads names its original in the field `external_ref`. |
| T3 Code, Paseo, Herdr, Rex, Paradev and OpenChamber | A place to run and watch coding agents. | Their own sessions. Issues and plans stay in the project. |
| BeadSpec | This app. It shows the data of all these tools in one window, and lets you edit issues. | Mostly just settings, unsaved text, and the marks and comments you make when you review a change. They stay on your computer. The work itself stays in the other tools. |
| BeadSpec’s MCP server | Gives coding agents the same issues and changes that you see in BeadSpec. The program is `beadspec-mcp`. | Nothing. What an agent changes with it is stored in Beads. |

### Beads

You look for an issue that nothing blocks (`bd ready`), claim it, comment on it and close it. In BeadSpec you do the same with the mouse or the keyboard. Agents use `bd` too.

- **Example:** `harbor-9k2.4`, the calendar, waits for `harbor-9k2.2` and `harbor-9k2.3`. When both are closed, `bd ready` lists it. Nobody has to change its status.
- **What it does not do:** It does not notice a commit or a merge. Somebody has to close the issue. Closed means that somebody said so, not that it was reviewed.
- **Do you need it?** Yes, for everything about issues. Beads alone is enough to track work.
- **If it is missing:** Install it in Settings > Tools & Updates. Then run `bd init` in the project folder. That makes a Git commit; `bd init --stealth --skip-agents` does not.

### OpenSpec

You write a change before the code and review it like code. After the work you archive it, and its requirements move into the specs.

- **Example:** The change `add-berth-reservations` has the requirement “Reject overlapping reservations”. Its scenario says: berth 4 is reserved from 11:00 to 13:00, so a request for 10:00 to 12:00 fails with status 409.
- **What it does not do:** It does not record who agreed, and `openspec validate` checks the form of the files, not your code. It does not know Beads: the link to the issues is made by BeadSpec.
- **Do you need it?** No. It helps when people or agents have to agree on behaviour first. A typo does not need a change.
- **If it is missing:** Install it in Settings > Tools & Updates, then run `openspec init` in the project folder. It asks for which agents it should add instruction files.

### Coding agents (Claude Code, Codex and others)

You start one in the project folder and give it an issue, for example “Do harbor-9k2.3”. You answer its questions, read the diff and run the tests.

- **Example:** The agent reads `harbor-9k2.3` with `bd show harbor-9k2.3`, reads the requirement “Search reservations” in the change, writes the endpoint and its tests, and commits.
- **What it does not do:** “Done” is what the agent says; nothing has checked it. An agent uses your issues and changes only if its instructions or your message tell it to.
- **Do you need it?** No. People can do all the work themselves. The providers of the AI models charge for their use.
- **If it is missing:** Install one from its maker, sign in, and start it in the project folder. BeadSpec does not install coding agents.

### Gas City

You hand an issue to an agent with `gc sling`, watch the agents in the Gas City view, and answer their mail.

- **Example:** In the sample, the agent `harbor/coder-1` has the issue `harbor-t1a`. Another agent, `mayor`, has sent you mail: “Email or text message for skippers?”. `gc mail inbox` lists that mail.
- **What it does not do:** It does not know OpenSpec. It reviews work only if you choose a workflow (formula) with a review step. We found no spending limit in it, so set one with your model provider.
- **Do you need it?** No. It is not needed for one agent that you start yourself. It needs Beads.
- **If it is missing:** Install it in Settings > Tools & Updates. Then follow the steps in the Gas City view: `gc init <folder>` makes a city, and `gc rig add <folder>` adds your project.

### GitNexus

Before you change a function, you look at the **Impact** tab of the issue to see what calls it. In **Code flows** you follow a path through code that you do not know.

- **Example:** For `createReservation`, Impact lists `handlePost` and `importSpreadsheet` as direct callers. The import is easy to forget, so you test it as well.
- **What it does not do:** “No callers” means that GitNexus found none. It does not prove that the code is unused. BeadSpec does not update the index by itself.
- **Do you need it?** No. Everything except Impact and Code flows works without it. It is free for noncommercial use only.
- **If it is missing:** Read the licence first. Then open **Code flows**: BeadSpec installs GitNexus there and makes the index with `gitnexus analyze --index-only`.

### Ruflo

Agents save a note at the end of a session and search the notes in the next one. You read them in the Memory view.

- **Example:** While it works on `harbor-4fd`, an agent stores: “The importer drops the last row if the file has no final newline.” The next session finds the note with `ruflo memory search`.
- **What it does not do:** A note changes nothing in Beads or OpenSpec, and nothing corrects a note that is no longer true. Decisions belong in the issue or the change.
- **Do you need it?** No. It is useful only if your agents already work with it. BeadSpec uses only its notes, saved sessions and reviews.
- **If it is missing:** Do nothing: the Memory view is hidden, and everything else works. If you want it, read its documentation first, because `ruflo init` adds many files to a project, among them `CLAUDE.md`.

### Linear, Jira, GitHub and GitLab

Colleagues who do not use Beads go on working there. You copy issues with `bd linear sync`, `bd jira sync`, `bd github sync` or `bd gitlab sync`.

- **Example:** The harbour office reports a problem in Jira. You run `bd jira sync --pull`, and the issue is in Beads. After the work is closed, `bd jira sync --push` updates Jira.
- **What it does not do:** Nothing is copied until somebody runs the command. If both sides changed, `bd` keeps the newer version by default. BeadSpec does not run this. Its tracker view only reads: it compares title, status and priority of both sides.
- **Do you need it?** No. If you do use both, agree on one place where people make changes.
- **If it is missing:** Nothing is missing. To copy issues, start with `bd jira --help` or the same for your tracker, and try `bd jira sync --dry-run` first. To compare both sides, switch on **Issue tracker** in Settings > Task source.

### T3 Code, Paseo, Herdr, Rex, Paradev and OpenChamber

You keep several agents open and switch between them. Each agent reaches your issues as it does in any terminal, with `bd` or BeadSpec’s MCP server.

- **Example:** One agent works on `harbor-9k2.3`, another on `harbor-4fd`. BeadSpec next to it shows both issues in progress once the agents have claimed them.
- **What it does not do:** Without add-ons they do not show your issues or plans. “Idle” there means that an agent is waiting, not that its issue is finished.
- **Do you need it?** No. Agents also run in a normal terminal, and BeadSpec needs none of them.
- **If it is missing:** Nothing is missing. Look at one when you often have several agents open.

### BeadSpec

You find work in **Ready**, read the issue next to its plan and its commits, and keep an eye on what agents do.

- **Example:** The page of `harbor-9k2.2` shows its description, what it blocks, its history and the commits that name it.
- **What it does not do:** It does not run coding agents by itself, and it does not commit, push or merge your code. If a tool behind it is out of date, BeadSpec shows old data.
- **Do you need it?** No. Every tool here works without BeadSpec. It saves you from asking each of them separately.
- **If it is missing:** You have it open.

### BeadSpec’s MCP server

You add it once to the settings of your agent. MCP is a common way for agents to use other programs. The agent starts the server when needed; the BeadSpec window does not have to be open.

- **Example:** You ask “What can I start on?”. The agent calls `issue_ready` and names `harbor-9k2.3`, with the reason: its blocker is closed.
- **What it does not do:** It has no tool that deletes something, edits OpenSpec files or starts agents. With `--read-only` it changes nothing at all.
- **Do you need it?** No. An agent with a terminal can run `bd` and `openspec` itself.
- **If it is missing:** Open **Settings > Coding agents**. BeadSpec shows what it would write to the settings of your agent, and writes it when you agree.

## How they work together

Harbor is an invented app for a harbour office. Clerks sometimes promise the same berth to two boats. The server should refuse the second reservation.

### Only Beads

For one person or a small team, when a short description is enough to start. People and coding agents take issues, do the work and close the issues.

| Step | What happens | Where to look for the truth | What is copied or linked |
|---|---|---|---|
| 1. Write an issue | You create the issue “Reject overlapping reservations” in BeadSpec or with `bd create`, and describe when a reservation must be refused. Beads gives it an ID, here `harbor-7fq`. | Beads. The description is the only agreement there is. | Nothing, because there is only one tool so far. |
| 2. Take the issue | Maya claims `harbor-7fq` in BeadSpec or with `bd update harbor-7fq --claim`. That sets the assignee and the status in one step. She writes the code herself or tells a coding agent to. | Beads, for who has the issue. | Nothing. People and agents read the same database, with `bd` or BeadSpec’s MCP server. |
| 3. Write the code | The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings (harbor-7fq)`. | The code in Git, for what the software really does. The GitNexus index is made from it and can be out of date. | BeadSpec finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change. |
| 4. Check and close | Somebody reviews the diff, runs the tests and closes `harbor-7fq`. Issues that waited for it become ready. | Beads, for the state of the work. That is the end of this setup. | Nothing. Later, the closed issue and its comments are the only record of why this rule exists. |

### Beads and OpenSpec

When people have to agree on what the software should do before the work starts. People and coding agents read the plan, take issues, do the work and close the issues.

| Step | What happens | Where to look for the truth | What is copied or linked |
|---|---|---|---|
| 1. Write the plan | You write an OpenSpec change. It has the requirement “The system SHALL reject a reservation that overlaps another reservation for the same berth”, and task 1.2 in `tasks.md`. | OpenSpec, for what the software should do. | Nothing. Beads does not know the plan yet. |
| 2. Agree on it | Somebody reviews the change, for example in a pull request. In BeadSpec you can mark each requirement as accepted, to keep track of your own review. | None of these tools records an approval. A merged pull request can serve as one. | Nothing. Accepted marks stay in BeadSpec’s data folder on your computer. OpenSpec and your colleagues do not see them. |
| 3. Turn tasks into issues | With **Import to Beads**, BeadSpec creates an epic (one issue that holds the whole change together) and one issue for each open numbered task. Task 1.2 becomes `harbor-9k2.2`. The import does not know which task waits for which. You add that yourself, for example with `bd dep add`. | From here on Beads, for who does it and how far it is. OpenSpec still holds what was agreed. | The task text is copied once, as the title. The label `openspec:<change>` links the issue to its change. |
| 4. Take the issue | Maya claims `harbor-9k2.2` in BeadSpec or with `bd update harbor-9k2.2 --claim`. That sets the assignee and the status in one step. She writes the code herself or tells a coding agent to. | Beads, for who has the issue. | Nothing. People and agents read the same database, with `bd` or BeadSpec’s MCP server. |
| 5. Write the code | The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings (harbor-9k2.2)`. | The code in Git, for what the software really does. The GitNexus index is made from it and can be out of date. | BeadSpec finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change. |
| 6. Check and close | Somebody compares the result with the requirement, reviews the diff and runs the tests. Then `harbor-9k2.2` is closed. An agent may close its own issue before anyone has looked. | Beads, for the state of the work. | BeadSpec ticks task 1.2 in `tasks.md` while the project is open in it. This works in one direction only, and not for projects that you open over SSH. |
| 7. Archive the change | When all tasks are done, you choose **Preview archive** and then archive, or run `openspec archive <change>`. You commit the changed files. | OpenSpec, for what the software should do from now on. The closed issues stay in Beads. | OpenSpec merges the requirements into `openspec/specs/` and moves the change to `openspec/changes/archive/`. |

### With Gas City

When several agents should take issues without a person starting each one. Somebody hands an issue to Gas City. It starts an agent, which does the work and closes the issue. People check the result.

| Step | What happens | Where to look for the truth | What is copied or linked |
|---|---|---|---|
| 1. Write the plan | You write an OpenSpec change. It has the requirement “The system SHALL reject a reservation that overlaps another reservation for the same berth”, and task 1.2 in `tasks.md`. | OpenSpec, for what the software should do. | Nothing. Beads does not know the plan yet. |
| 2. Agree on it | Somebody reviews the change, for example in a pull request. In BeadSpec you can mark each requirement as accepted, to keep track of your own review. | None of these tools records an approval. A merged pull request can serve as one. | Nothing. Accepted marks stay in BeadSpec’s data folder on your computer. OpenSpec and your colleagues do not see them. |
| 3. Turn tasks into issues | With **Import to Beads**, BeadSpec creates an epic (one issue that holds the whole change together) and one issue for each open numbered task. Task 1.2 becomes `harbor-9k2.2`. The import does not know which task waits for which. You add that yourself, for example with `bd dep add`. | From here on Beads, for who does it and how far it is. OpenSpec still holds what was agreed. | The task text is copied once, as the title. The label `openspec:<change>` links the issue to its change. |
| 4. Hand it to an agent | You run `gc sling <agent> harbor-9k2.2`. Gas City starts a session if none is free, and the agent claims the issue. If it has a question, it sends mail to `human`, which means you, and may wait for the answer. | Beads, for who has the issue. If the agent stops, the issue is still there for another one. | The issue is not copied. Gas City adds a convoy, an entry in Beads that points to the issue and counts what is closed. |
| 5. Write the code | The check goes into `createReservation`. If the project has a GitNexus index, the **Impact** tab first shows what calls that function. The commit message names the issue: `Refuse double bookings (harbor-9k2.2)`. | The code in Git, for what the software really does. The GitNexus index is made from it and can be out of date. | BeadSpec finds the commit by the ID in its message and lists it under **Code changes**. The issue itself does not change. |
| 6. Check and close | Somebody compares the result with the requirement, reviews the diff and runs the tests. Then `harbor-9k2.2` is closed. An agent may close its own issue before anyone has looked. | Beads, for the state of the work. | BeadSpec ticks task 1.2 in `tasks.md` while the project is open in it. This works in one direction only, and not for projects that you open over SSH. |
| 7. Archive the change | When all tasks are done, you choose **Preview archive** and then archive, or run `openspec archive <change>`. You commit the changed files. | OpenSpec, for what the software should do from now on. The closed issues stay in Beads. | OpenSpec merges the requirements into `openspec/specs/` and moves the change to `openspec/changes/archive/`. |

## What does not happen by itself

**A merge does not close its issue.** BeadSpec shows commits and pull requests that name the issue, and leaves its status alone. `bd orphans` lists open issues that a commit message mentions.

**Ticks in the plan go one way.** Closing an issue ticks its task. Ticking a line in `tasks.md` closes no issue, and reopening an issue does not remove the tick. BeadSpec shows ticked tasks whose issue is still open. Without BeadSpec, nothing ticks the tasks: OpenSpec and Beads do not know each other.

**A changed plan does not change its issues.** Import copies the text once. If you reword a task later, its issue keeps the old title, and BeadSpec leaves a pair alone when it cannot tell whether they still belong together. Importing again only adds tasks that have no issue yet.

**Valid, complete and closed are not approved.** `openspec validate` checks the form of the files. “Complete” counts ticks. “Closed” is what the last worker said. None of them runs your tests.

**`git push` does not send the issues.** The Beads database is not in Git. Others get your issues with `bd dolt push` and `bd dolt pull`. Plans are in Git, so a colleague can have the plan without its issues.

**Worktrees share the issues, but not the plans.** All worktrees of a repository use one Beads database. The files in `openspec/` belong to the branch. BeadSpec ticks `tasks.md` in the folder that you opened, so the tick is missing in other branches until you merge.

**The copy in Jira or Linear gets old.** Nothing is copied between two runs of `bd jira sync`. If both sides changed, the newer version wins and the other edit can be lost. `--dry-run` shows what would happen.

**GitNexus describes an older commit.** After new commits, Impact can miss a caller. BeadSpec says that the index is out of date, and you update it.

**Agents spend money while nobody looks.** Gas City can start work by a schedule (an order). An agent that waits for an answer makes no progress. Look at **Needs you** in the Gas City view, and use `gc suspend` to pause a city.

Checked on 23 December 2026 with `bd` 1.4.1, `openspec` 2.4.2, `gc` 1.5.3 and `gitnexus` 1.6.12. Ruflo 3.88.1 and the agent environments: read in their source and documentation, not run.
