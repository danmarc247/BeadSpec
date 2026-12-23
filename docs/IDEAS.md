# BeadSpec: features and ideas

Every idea found in the plans, reports and requests of the overhaul, listed once and grouped by topic.
State: 23 December 2026, `main` with PR #25 and PR #18 merged.

**How to read the status**

| Status | Meaning |
|---|---|
| Shipped | On `main` |
| In review | Built on a branch, not merged |
| In progress | Being built, or partly on a branch |
| Planned `.12` | Has a Beads issue: `.12` means `BEADSPEC-oy5ed.12` |
| Not tracked | No Beads issue when the list was written; section 17 lists those created since. "Fits `.12`" names the issue it could join |

**Request** marks something the project owner asked for that is not finished.
The last column names the report with the details. The reports are working notes and are not in this repository.

## 1. Requests that are not finished

| Request | Status | Section |
|---|---|---|
| As many Gas City features as possible, visual and creative | Planned `.7` | 4 |
| Manage Gas City packs, with a clear and great looking UI | Planned `.10` | 5 |
| Work on OpenSpec changes with agents | Planned `.12` | 3 |
| Shorter README and new docs with screenshots that can be made on Windows too | In progress `.8` | 14 |
| Filters in every view | Partly shipped, rest planned `.13` | 2 |
| Sample project in the desktop app, reset at each start | Planned `.14` | 11 |
| Simple and advanced mode, and views that can be switched off | Planned `.16` | 11 |
| Tutorial for project managers and for developers | In progress `.17` | 11 |
| Neutral, adaptive design in the whole app | Partly shipped, rest in progress `.21` | 10 |
| Optional Linear and Jira sync with a wizard | Planned `.19` | 8 |
| Show the outside issue a piece of work came from, or none | Planned `.38` | 8 |
| Install, update and remove the tools, also on remote machines | In review `.34` | 7 |
| Several remote machines, local and demo as environments | Planned `.35` | 7 |
| Web view for the browser and the phone | Planned `.36` | 7 |
| Show commits and pull requests with changed lines for a bead or change | In progress `.37` | 9 |
| A complete BeadSpec MCP server that keeps the app in step with a coding tool beside it | Planned `.39` | 7 |
| Use BeadSpec with only some of the tools, and a project manager preset | In review `.40` | 7 |
| Use what the evaluated workflow frameworks and Beads tools offer | Evaluated `.15`, building planned `.26` `.27` `.28` | 5, 8 |
| Update all dependencies | In progress on `chore/update-dependencies`, not tracked | 13 |
| One small real Gas City test with Codex, with little spending | Not tracked | 13 |
| Visual test on real Windows 11 | Tool shipped, test with a real project not done, not tracked | 13 |
| Look at T3 Code and Paseo for design ideas | Report done, the ideas are not tracked | 10 |
| Keep looking for new Beads plugins and bridges | Survey done, repeat it regularly, not tracked | 8 |

## 2. Issues, lists and daily work

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Links open issues from every view. Ready shows exactly what Beads calls ready. P0 is supported everywhere. System records are hidden, with a switch to show them. | `.3` | #23 |
| Descriptions, comments and answers never lose text. | `.2` | #8 |
| Setting an issue back to Open works for every status. | `.23` | #13 |
| Large projects stay fast through one shared issue snapshot, grouped reads and lists that draw only what is visible. | `.20` | #22 |
| Live Mode refreshes issues and specs every 5, 15 or 30 seconds and pauses when hidden. | `.30` | #19 |
| Shared filter bar in Activity, Formulas and OpenSpec. | `.13`, part 1 | #12, #21 |

### Open

| Idea | Status | Detail |
|---|---|---|
| **Request:** Filters in all other lists: issues, Ready, memory, sessions, worker findings, Gas City, packs and code views. Remembered per project and view. | Planned `.13` | BRIEF.md |
| Saved filter views with a name. | Not tracked (fits `.13`) | design-inspiration/REPORT.md, ecosystem/REPORT.md |
| Advanced query box for people who know the Beads query language. | Not tracked (fits `.13`) | landscape/report.md |
| One "Needs you" page: questions, waiting agents, failed steps, replies and finished work that is still open. "Answer and close" or "Answer and hand back". | Planned `.25` | INTEGRATION-PLAN.md |
| Work through "Needs you": sorted by answer, repair and review, moves to the next item, with Undo where possible. | Not tracked (fits `.25`) | design-inspiration/REPORT.md |
| Answer a question by choosing one of its options, if the options are stored as data. | Not tracked (fits `.25`) | design-inspiration/REPORT.md |
| Show gates: what waits for a person, a timer or a build, and since when. Check for expired timers. | Not tracked (fits `.25`) | PLAN.md |
| Find finished work that is still open, for example after a merged pull request. | Planned `.25` | ecosystem/REPORT.md |
| Create a complete issue in the main window, with drafts and "Create another". The palette entry "Create new task" does nothing today. | Not tracked (`.27` covers only the similar issue check and import) | PLAN.md |
| Show similar issues while typing. An optional second step may compare by meaning. | Planned `.27` | ecosystem/REPORT.md |
| Import findings of a code scan as issues, with a preview. | Planned `.27` | ecosystem/REPORT.md |
| Screenshots on issues. | Not tracked, needs a decision (section 15) | ecosystem/REPORT.md |
| Show and edit all fields: design, acceptance criteria, notes, dates, estimate, type, parent and outside reference. | Not tracked | PLAN.md |
| Warn when somebody else changed the issue meanwhile. Keep both texts and let the user choose. | Not tracked | PLAN.md |
| Custom statuses and types from the project. | Not tracked | PLAN.md |
| Links in words: blocks, part of, related, found while working on. | Not tracked | PLAN.md |
| Put off an issue until a date, with due dates and an overdue filter. The menu must say that this also hides it from agents. | Not tracked | design-inspiration/REPORT.md, landscape/report.md |
| Mark an issue as a duplicate or as replaced by another. | Not tracked | landscape/report.md |
| Board with Blocked, Ready, In progress and Done. Moving works by keyboard too. Columns may follow the project's own statuses. | Not tracked | PLAN.md, ecosystem/REPORT.md |
| Epic plan: which work can run at the same time, and which epics can be closed. | Not tracked | PLAN.md |
| Say in words why an issue is ready or blocked, in every view. Partly there in Ready. | Not tracked | ecosystem/REPORT.md |
| Show dependency circles and the longest chain of dependent work. | Not tracked | landscape/report.md, ecosystem/REPORT.md |
| Add a dependency by drawing it in the graph. | Not tracked | ecosystem/REPORT.md |
| Find stale claims: work in progress that nobody touched for a long time, oldest first. | Not tracked | landscape/report.md, ecosystem/REPORT.md |
| Mark new results until they are seen, and allow "Mark as unread". This is personal and must not be written to Beads. | Not tracked | design-inspiration/REPORT.md |
| "Since your last visit": what changed while you were away. | Not tracked | INTEGRATION-PLAN.md |
| Undo message after a status change. | Not tracked | ecosystem/REPORT.md |
| Copy a hand-off text for a coding agent, and check the agent setup of a project. | Not tracked | PLAN.md |
| Copy a reference with id, title and link that also works in another program. | Not tracked | design-inspiration/REPORT.md |
| Command palette that reaches every view, issue, change and action. Recent items come first and results do not jump. | View list planned `.16`, rest not tracked | design-inspiration/REPORT.md, ux/report.md |
| Focus view should ask who you are instead of using a default name. "Mine" as its own entry. | Not tracked | ux/report.md |
| Folded groups show their most urgent state. | Not tracked (fits `.21`) | design-inspiration/REPORT.md |
| Hide a label that all visible rows share. | Not tracked (fits `.21`) | ux/report.md |
| Restore open tabs and split panes from a link. | Not tracked | ux/report.md |
| Decision list that shows which decision replaced which. | Not tracked | ecosystem/REPORT.md |
| View for running workflows and short-lived work items of Beads. | Not tracked | landscape/report.md |
| Formula form for variables, with a preview of the steps. Rename "Pour" to "Start". Formulas with required variables cannot be started today. | Not tracked | PLAN.md |
| Group the Activity log by issue and fold routine entries. Load more than the newest 1,000 events. | Not tracked | design-inspiration/REPORT.md, wave1-reviews.md |
| Split the Health view: checks, formulas, sessions and reviews are different things. | Not tracked (fits `.16`) | ux/report.md |
| Memory view as a tree of names. | Not tracked | ux/report.md |
| Read Beads' own memories, as an alternative to Ruflo. | Not tracked | landscape/report.md |
| Search in past agent sessions, linked to issues and changes. | Not tracked, needs a decision (section 15) | cass/REPORT.md |

## 3. OpenSpec

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Review each requirement: word by word differences, accept, undo and comment. Specs browser, validate all, create and archive. | `.11` | #21 |
| `tasks.md` ticks the right task, never removes a tick, and a second import makes no duplicates. | `.24` | #15 |
| The OpenSpec path in Settings is used. | `.32` | #24 |

### Open

| Idea | Status | Detail |
|---|---|---|
| **Request:** Explore an idea in a chat with an agent, with notes, open questions and decisions beside it. | Planned `.12` | openspec/PLAN.md |
| **Request:** Turn it into an outline, then into a complete change. | Planned `.12` | openspec/PLAN.md |
| **Request:** Build a change with an agent in its own worktree, with approvals and limits for money and time. | Planned `.12` | openspec/PLAN.md |
| First steps that need no agent: copy a ready prompt, and prepare the worktree for a change. | Planned `.12` | openspec/PLAN.md |
| Support Claude Code and Codex first, then Gemini, OpenCode and Copilot. | Planned `.12`, Claude needs a decision (section 15) | openspec/PLAN.md |
| Build with a Gas City agent instead. | Planned `.12` | openspec/PLAN.md |
| Preview before import: which issues will be created, with dependencies read from the task text. Today's import sets none. | Not tracked. Replaces the old change `openspec-task-mapping-and-sync` (`BEADSPEC-v5qh`) | bridge/REPORT.md |
| Show differences after the plan was edited, with one choice per difference. | Not tracked, same as above | bridge/REPORT.md |
| Stage line per change: proposal, specs, design, tasks, in Beads, running, done, verified, archived. | Not tracked | bridge/REPORT.md |
| Send a whole change to a Gas City, with a preview and "Take back" for work that has not started. | Not tracked (fits `.7` or `.12`) | bridge/REPORT.md, INTEGRATION-PLAN.md |
| Custom OpenSpec schemas and presets. Stores and worksets later, if at all. | Not tracked, low value | landscape/report.md |
| Count progress in the OpenSpec cards exactly as the Progress view does. | Not tracked, check first what is left | progress/DESIGN.md |

## 4. Gas City

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Read-only views: Overview, Agents, Rigs, Convoys, Orders, Mail, Activity, and the page "What is Gas City?". | `.5` | #14 |

### Open: the parts of the visual design

All are part of the **request** in `.7`. The design with mockups is finished. The plan that splits it into branches was never written.

| Idea | Status | Detail |
|---|---|---|
| City map: projects as blocks, agents as windows, work as trucks. Colour only reports a state, and a list shows the same facts. | Planned `.7` | gascity-design/spec.md |
| Live session window: read what an agent does, answer its question, send a message, put it to sleep or stop it. A wall shows several at once. | Planned `.7` | gascity-design/spec.md |
| Send work: choose what and who, and see what starts now and what waits. | Planned `.7` | gascity-design/spec.md |
| Formula gallery, blueprint with a checked form, and a run viewer that shows each step. Stop a run. | Planned `.7` | gascity-design/spec.md |
| Formula editor with validation. | Planned `.7` | gascity2/report.md |
| Orders as a departures board: run now, turn on or off, history, and a form for new orders. | Planned `.7` | gascity-design/spec.md |
| Convoys as roads. Work that stands still comes first. Create, add to and close convoys. | Planned `.7` | gascity-design/spec.md |
| Inbox for questions, failures and mail, with reply, archive and "Make this a bead". | Planned `.7`, shares its data with `.25` | gascity-design/spec.md |
| Activity replay: what was going on at a past moment. | Planned `.7` | gascity-design/spec.md |
| Usage: tokens and estimated cost, always marked as an estimate. | Planned `.7` | gascity-design/spec.md |
| City builder: name, projects, crew size and check, while the city grows on screen. | Planned `.7` | gascity-design/spec.md |
| Interactive tour that follows one bead and lets the reader crash an agent. | Planned `.7` | gascity-design/spec.md |
| Pause and resume agents, projects and cities. Start and stop a city. Add a project with a preview of what changes. | Planned `.7` | gascity2/report.md |
| Show if agent programs are signed in, explain the settings, and list what the city waits for. | Planned `.7` | gascity2/report.md |
| Fixed rules: "Sent" is not "Done". Warn before work goes to something paused, and before a timed order is switched on. Show permissions and effort before a start. | Planned `.7` | gascity2/report.md |
| Use the event stream of the city instead of asking again and again. | Not tracked (fits `.7`) | wave1-reviews.md |
| Gas City entries in the command palette. | Not tracked (fits `.16`) | wave1-reviews.md |
| Provider name on agent sessions in the issue views. | Not tracked | landscape/report.md |
| Say "Waiting for 2 agents" when an agent waits for other work, apart from waiting for you. | Not tracked (fits `.7`) | design-inspiration/REPORT.md |
| Cities inside WSL seen from the Windows app. Projects in WSL work, cities are not confirmed. | Not tracked | wave1-reviews.md |
| Convert a project with a built-in Beads database so that it can join a city, with a backup and a clear yes. | Not tracked, needs a decision (section 15) | bridge/REPORT.md |

## 5. Packs and workflows

| Idea | Status | Detail |
|---|---|---|
| **Request:** Packs home with "Installed" and "Discover". Cards say in plain words what you get. | Planned `.10`. The research is done, the screen design was interrupted and has no spec | packs/report.md |
| Look inside a pack before adding it: contents, requirements, and what will run on this computer and when. | Planned `.10` | packs/report.md |
| Choose where a pack applies, try the change on a copy first, make a backup and undo if the city breaks. | Planned `.10` | packs/report.md |
| Updates with a comparison, repair, cleanup, and removal that says what stops working. | Planned `.10` | packs/report.md |
| Add another catalogue, or a pack by address or folder, with stronger warnings. | Not tracked (fits `.10`) | packs/design-unfinished/NOTES.md |
| Suggest starter packs in the city builder. | Not tracked (fits `.10`) | packs/design-unfinished/NOTES.md |
| Never call a pack safe, and invent no ratings or badges. | Planned `.10` | packs/report.md |
| "Choose how work is done": Superpowers first, then Compound Engineering, gstack and BMAD, through one form built from formula data. | Planned `.28` | packs/REPORT.md |
| PR Pipeline only through the general support, with two formulas hidden. | Planned `.28` | packs/REPORT.md |
| Hide the many workflow steps a run adds to issue lists, counts and graphs. | Not tracked, first step for `.28` | packs/REPORT.md |
| Setup check per project before a workflow starts. Missing check files are added only after a yes. | Not tracked (fits `.28`) | packs/REPORT.md |
| Stage tracker that shows "Stuck" and "Waiting for you" correctly, and a results panel with documents and verdicts. | Not tracked (fits `.28`) | packs/REPORT.md |

## 6. Progress for project managers

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Progress view: how complete plans are, what is stuck and why, what needs a decision, what is next, and a trend. An estimate as a range, a status report to copy, and printing. | `.18` | #25 |
| "Working on now" shows plans and issues in work and follows Live Mode. | `.18` | #25 |

### Open

| Idea | Status | Detail |
|---|---|---|
| One line such as "5 finished and 1 got stuck since yesterday". | Not tracked | design-inspiration/REPORT.md |
| Better estimates from the estimate field, then from size labels. Issues without a size are counted apart. | Not tracked | INTEGRATION-PLAN.md |
| Timeline of plans that marks what is measured and what is estimated. | Not tracked | ecosystem/REPORT.md |
| Releases with the scope that was added later. | Not tracked | ecosystem/REPORT.md |
| How long work takes, shown as a spread and not as one average. | Not tracked | ecosystem/REPORT.md |
| Map of remaining work, sized by amount. | Not tracked | ecosystem/REPORT.md |
| Read-only page to share with people who do not have BeadSpec. | Not tracked | INTEGRATION-PLAN.md |
| Live view for a second screen. | Not tracked | ecosystem/REPORT.md |

## 7. Platform, environments and access

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Open projects inside WSL from the Windows app. The project list works on Windows and shows no doubles on macOS. | `.22` | #20 |
| Background helpers stop with the app, and server projects are recognised. | `.31`, `.33` | #24 |

### Open

| Idea | Status | Detail |
|---|---|---|
| **Request:** Open projects that have only Beads, OpenSpec, Gas City or Git. Switch the outside task source, OpenSpec, Gas City and the Git and code views on or off for the whole app. | In review `.40`, branch `feat/modular-platform` | Beads issue |
| **Request:** Project manager preset that hides Git and code detail and can still be changed. | In review `.40` | Beads issue |
| **Request:** Wizard to check, install, update and remove Beads, OpenSpec, Gas City and GitNexus on this computer, in WSL and over SSH. It shows the exact command and asks first. | In review `.34`, branch `feat/tool-wizard` | Beads issue |
| **Request:** Environments: Local with WSL, several remote Linux machines, and Demo. Import SSH hosts, check the connection, open a terminal at an agent session. | Planned `.35` | Beads issue |
| Fast remote access: live updates, `tasks.md` sync and code views over SSH too. | Planned `.35` | Beads issue |
| **Request:** Web view for the browser and as a phone app, reached privately over Tailscale Serve. | Planned `.36` | Beads issue |
| Compact form of the web view that fits in the preview pane of a coding tool. | Not tracked (fits `.36`) | IDEAS-handoff.md |
| Small native iPhone app around the web view, with Face ID and push messages. | Not tracked, later | Session notes |
| **Request:** BeadSpec MCP server for projects, sync, Beads, OpenSpec, Gas City, GitNexus and traceability. | Planned `.39` | Beads issue |
| **Request:** "Follow MCP context": BeadSpec opens the project and issue that the coding tool beside it works on. | Planned `.39` | Beads issue |
| First start and recovery screen: no Beads, no project, or a failed connection, each with a way forward. Includes a folder picker. | Partly planned in `.16` and `.40`, rest not tracked | PLAN.md |
| Larger start window with a sensible minimum. It still opens at 800 x 600. | Not tracked (fits `.21`) | PLAN.md, SPEC.md |
| Test against a shared Beads server. | Planned `.29` | INTEGRATION-PLAN.md |
| Show sync state and conflicts, read only. | Not tracked | landscape/report.md |
| Clear message when an old Beads store needs a migration, and when a check is not available for this kind of store. | Not tracked | landscape/report.md |
| Check that newer Beads versions work, starting with 1.4.2. | Not tracked | landscape/report.md |
| Notifications for "assigned to you" and "no longer blocked". The switches in Settings do nothing today: finish or remove them. | Not tracked | PLAN.md |
| Quieter notifications: badge only for "Needs you", and hidden titles on a lock screen. | Not tracked | design-inspiration/REPORT.md |
| Tray: a working create form and a count, or remove both. | Not tracked | docs/report.md, SPEC.md |
| App updates: this fork's own signed updates, or no updater. The setting still points to the original project. | Not tracked, needs a decision (section 15) | PLAN.md |

## 8. Trackers and other tools

| Idea | Status | Detail |
|---|---|---|
| **Request:** At the start, choose None, Linear, Jira, GitHub or GitLab as the source of work. None always works. | Planned `.38` | TRACKERS.md |
| **Request:** Dashboard part for the outside tracker, and a read-only page that links outside issue, bead, change and pull request. | Planned `.38` | Beads issue |
| **Request:** Linear and Jira sync through Beads' own commands. Off by default, with a wizard or a plain form, a preview, and tokens in the system keychain. | Planned `.19` | TRACKERS.md |
| First version only sends, or only reads. Each read is guarded, because Beads can drop links and other data on a pull. | Planned `.19` | TRACKERS.md |
| **Request:** Local mock servers for Linear, Jira, GitHub Issues and GitLab Issues, for development, tests and the sample data. | In progress `.19` | TRACKERS.md |
| **Request:** Install native BeadSpec skills and the MCP server for Claude Code, Codex, Antigravity, OpenCode and Pi from Settings. | Planned `.41` | Beads issue |
| **Request:** T3 Code as an optional integration: shared context, prefilled drafts that are never sent automatically, later small views in the chat. | Planned `.42` | Beads issue |
| **Request:** Paseo as an optional integration: shared context, links, later a small plugin. Recommend the existing Paseo Beads plugin instead of rebuilding it. | Planned `.42` | Beads issue |
| **Request:** Tests for every integration: missing, too old, broken, working, switched off, and setup in a temporary folder. | Planned `.43` | Beads issue |
| Two-way sync, once Beads has fixed these problems. | Not tracked, later | TRACKERS.md |
| Azure DevOps and Notion through the same screen. | Not tracked, later | TRACKERS.md |
| Disconnect that says what stays behind. | Planned `.19` | TRACKERS.md |
| Integrations registry: one data file per tool, on or off per project, and clear states from "Not installed" to "Not working". | Planned `.26` | INTEGRATION-PLAN.md |
| "Add tools" page with links to useful Beads tools. | Not tracked (fits `.26`) | ecosystem/REPORT.md |
| Say in Settings which tools send anonymous usage data and how to turn it off. | Not tracked (fits `.26`) | ecosystem/REPORT.md |
| **Request:** Repeat the survey of Beads plugins and bridges, for example after each Beads release. | Not tracked | ecosystem/REPORT.md |

## 9. Code, Git and GitNexus

### Shipped

| Idea | Issue | PR |
|---|---|---|
| GitNexus 1.6 works: code flows with all steps, symbol page, impact in both directions, choice between equal names, and a correct state. Indexing changes no project files. | `.4` | #10 |

### Open

| Idea | Status | Detail |
|---|---|---|
| **Request:** Commits and pull requests for a bead or change, with a viewer for changed lines and a jump to the impact in GitNexus. | In progress `.37`, branch `feat/git-traceability` | Beads issue |
| Reviewed files open again when they change. | Not tracked (fits `.37`) | design-inspiration/REPORT.md |
| "What this task touches": changed symbols, affected flows and risk for a branch. | Not tracked (fits `.37`) | gitnexus/report.md |
| Circular imports, and "how are these two connected?". | Not tracked | PLAN.md |
| Overview of the named areas of the code. | Not tracked | gitnexus/report.md |
| List of indexed projects in Settings. | Not tracked | gitnexus/report.md |
| Refresh marked symbols in descriptions after indexing. | Not tracked | wave1-reviews.md |

## 10. Design, layout and accessibility

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Neutral colours for light and dark, tested contrast, shared parts, the Inter font on every system, and tests that stop raw colours from coming back. | `.21`, part 1 | #17 |

### Open

| Idea | Status | Detail |
|---|---|---|
| **Request:** New shell: sidebar in groups, narrow rail, and a drawer on small windows. No global header. | Planned `.21` | SPEC.md |
| **Request:** New issue rows, list and detail side by side or stacked with Back, and new issue detail, filter, change and dashboard parts. | Planned `.21` | SPEC.md |
| **Request:** Text size from 90 to 150 percent, density, and larger targets for touch. | Planned `.16` and `.21` | SPEC.md |
| Platform details: shortcut names, scroll bars, high contrast and reduced motion. | Planned `.21` | SPEC.md |
| Small windows for tray and quick capture in the new design. | Planned `.21` | SPEC.md |
| Screenshot tests at four widths and in both themes, with checks for target size and sideways scrolling. | Planned `.21` | SPEC.md |
| Automated accessibility checks for every view. The 14 open lint warnings go to zero and then become errors. | Planned `.16` | BRIEF.md |
| One Tab stop per list, a skip link, `F6` between areas, and dividers that work by keyboard. | Planned `.21` | SPEC.md, ux/report.md |
| Every view has its own loading, empty, no match, error, missing tool and old data state. | Planned `.21` | SPEC.md |
| Amber only when a person must act or something is stuck. Decided; old uses must change. | Planned `.21` | BRIEF.md |
| Side details become a sheet on a phone. | Not tracked (fits `.21`, `.36`) | design-inspiration/REPORT.md |
| Show number shortcuts on tabs while the modifier key is held. | Not tracked | design-inspiration/REPORT.md |
| Written rule: a late badge or count must not move the row. | Not tracked (fits `.21`) | design-inspiration/REPORT.md |
| Dark title bar in the light theme, and a dependency graph that stays black in light. | Not tracked (fits `.21`) | winvisual/REPORT.md, SPEC.md |

## 11. Getting started and learning

| Idea | Status | Detail |
|---|---|---|
| Browser demo with the Harbor sample data. | Shipped `.6`, PR #7 | |
| **Request:** "Try the sample project" in the desktop app. It resets at each start and only ever deletes a folder the app made. | Planned `.14` | BRIEF.md |
| **Request:** Simple mode by default with at most seven sidebar entries. Advanced mode adds expert views and technical detail. | Planned `.16` | BRIEF.md |
| **Request:** Hide or show each view. Hidden views stay reachable, and trouble in them still shows under "Needs you". | Planned `.16` | BRIEF.md |
| One question at first start sets the starting views. | Planned `.16` | BRIEF.md |
| **Request:** Tutorial with two complete wordings that can be switched at any step. No GitNexus for project managers. | In progress `.17`, branch `feat/tutorial`. The texts are written but not on the branch | CURRICULUM.md, DECISIONS.md |
| Let a real project manager read the tutorial. | Not tracked (fits `.17`) | manager-review.md |
| Tell developers where a Gas City agent puts its code. No tutorial step answers this. | Not tracked (fits `.17`) | developer-review.md |
| Help opens the page for the current view. It still opens the docs of the original project. | Not tracked (fits `.8`) | docs/report.md |

## 12. Known bugs and small repairs

None of these has its own issue in the overhaul epic, unless a number is given. Some were found before the last merges, so check them first.

| Item | Detail |
|---|---|
| Arrow keys move the list while the decisions window is open. | wave1-reviews.md |
| Some shortcuts clash on French keyboards. | wave1-reviews.md |
| Search adds one step to the history for every letter. | wave1-reviews.md |
| Rows do not show the type of a system record. | wave1-reviews.md |
| The warning about an unsaved draft does not name the issue. | wave1-reviews.md |
| A checklist with 2,000 items is slow. | wave1-reviews.md |
| Internal records of Gas City, such as mail and sessions, can appear in issue lists. | wave1-reviews.md |
| Some messages show raw internal text. Paths in Settings are not checked. | ux/report.md |
| The divider saves its place on every small move. | ux/report.md |
| React warnings about missing keys and dialog titles. | IDEAS-handoff.md |
| Clippy warning in the store tests when all targets are checked. | IDEAS-handoff.md |
| Unreliable test of a closed port: `BEADSPEC-mb0ls`. | wave1-reviews.md |
| `recharts` is still installed but not used. The dependency branch removes unused packages. | docs/report.md |
| The test data window and its badge were never looked at, and a stop signal may leave the app running. | testdata/REPORT.md |

## 13. Quality, tests and releases

### Shipped

| Idea | Issue | PR |
|---|---|---|
| Reliable CI with frontend tests. | `.1` | #5 |
| Test data mode with real Beads and OpenSpec projects, and integration tests on Linux and Windows. | `.9` | #18 |
| Version tool, and release text from the changelog. | none | #6, #9 |
| Visual test tool for Windows 11. | none | #11, #16 |

### Open

| Idea | Status | Detail |
|---|---|---|
| Release 0.3.0. There is no 0.2.1. Versions stay below 1.0. | In review, PR #26 | CHANGELOG.md on that branch |
| **Request:** Update all dependencies. Start again on the newest `main`, because the branch is far behind. | In progress, not tracked | RESUME.md |
| **Request:** One small real Gas City test with Codex. | Not tracked | BRIEF.md |
| **Request:** Windows 11 test with a real project, at 100 and 125 percent scaling. | Not tracked | winvisual/REPORT.md |
| Test the packaged app on macOS, Windows and Linux, with a screen reader and a real SSH machine. | Not tracked | wave1-reviews.md |
| Automatic test of the desktop app from start to end. | Not tracked | testdata/REPORT.md |
| Contract tests that compare recorded answers with the real tools. | Not tracked | ecosystem/REPORT.md |
| Compare the shortcut page with the code, and check outside links on a schedule. | Not tracked (fits `.8`) | docs/report.md |
| Clean up OpenSpec: archive finished changes, and close or update the roughly 190 older open issues outside the epic. | Not tracked | docs/report.md, PLAN.md |
| Make all OpenSpec documents pass the strict check: `BEADSPEC-ukob5`. | Planned | docs/report.md |
| Update the specs for smart views, list grouping, notifications and charts. They describe things the app does not do. | Not tracked | wave1-reviews.md, docs/report.md |
| Sign the installers. | Not tracked, needs a decision (section 15) | docs/pending-claims.md |

## 14. Documentation

| Idea | Status | Detail |
|---|---|---|
| **Request:** Short README and docs ordered by what readers want to do, with pages for Gas City, SSH, GitNexus and large projects. | In progress `.8`, branch `docs/restructure` | docs/report.md |
| **Request:** Make all screenshots with one command on any system. The images are not made yet. | In progress `.8` | docs/pending-claims.md |
| Check every claim in the new docs against `main` before the merge. WSL and Gas City changed most. | In progress `.8` | docs/pending-claims.md |
| Correct links, logo and icon of the docs site, and remove an unfinished sentence on the integrations page. | In progress `.8` | docs/report.md |
| Glossary with the words used in the app, including "plan" and "item". | In progress `.8` | docs/report.md, progress/DESIGN.md |
| Publish the docs with GitHub Pages. | Waits for the owner | docs/report.md |

## 15. Open decisions

| Question | Recommendation |
|---|---|
| May BeadSpec start the user's own Claude Code? Check the terms first. | Build the parts of `.12` that need no agent first |
| Search in past sessions: own small search, an optional outside tool, or none? | Own small search on a library with a plain MIT licence |
| May "Add tools" link to programs with a restricted licence? | Not until the owner decides |
| Where are screenshots on issues stored: in the project or only on this computer? | None yet |
| Offer to convert a project's Beads database for Gas City? | Only with a backup and a clear yes |
| Updater: remove it, or publish signed updates of this fork? | Remove it for now |
| Notifications: two working events, or none? | Two working events |
| Should installers be signed? | None yet |
| Which size field should the estimate use? | Estimate field first, then size labels |
| Which spending and time limits should agents have by default? | Low limits that the user can change |

Already decided: the app never removes a tick by itself, amber has one meaning, GitHub Issues stay off, and BeadSpec itself stays a separate app. Small companion plugins that open it are allowed.

## 16. Looked at and left out

| Idea | Why |
|---|---|
| Buttons for deleting old issues, raw database commands or store migration | They can delete data |
| AI duplicate search without a cost notice | It sends issue text to a paid service |
| GitNexus wiki, server mode and text search | They send code out, are unreliable or did not work when tested |
| The tool beads-plan | It makes duplicates. Only its preview idea is used |
| Budgets and end dates for Gas City work | Gas City has no data for them |
| Results per person | It would turn a plan view into a ranking |
| Custom themes, moving marks in lists, and coloured logos in rows | They work against the calm design |

## 17. Issues created from this list

These ideas were marked "Not tracked" above and now have a Beads issue. The issue is the current state.

| Issue | Idea |
|---|---|
| `.44` | Create issues in the main window |
| `.45` | First start and recovery screen |
| `.46` | Finish pack design and Gas City branch plan |
| `.47` | Edit all issue fields with conflict warning |
| `.48` | Formula variables form |
| `.49` | OpenSpec import preview |
| `.50` | Hide workflow steps in issue lists |
| `.51` | Notifications and tray: finish or remove |
| `.52` | Updater: remove or make our own |
| `.53` | Update dependencies on the newest main |
| `.54` | Real tests: Codex in a Gas City, Windows 11 with WSL |
| `.55` | Put off, due dates and duplicates |
| `.56` | Send an OpenSpec change to a Gas City |
| `.57` | Board view |
| `.58` | Clean up finished OpenSpec changes and old issues |
| `.59` | Seen and unseen changes, since your last visit |
