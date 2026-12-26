# Gas City

[Gas City](https://docs.gascity.com) runs several coding agents and hands them issues. BeadSpec+ shows its cities, agents, mail, orders and workflow runs. You can also [start and stop a city](#control-a-city), [look into the session of an agent](#look-into-a-session), [send work](#send-work-to-a-city), change its [packs](./packs.md), set up the [chat from Slack or Discord](./gas-city-chat.md) and answer agents, here or in [Needs you](./needs-you.md). Nothing in a city changes until you ask for it. For what it does next to the other tools, see [How the Tools Fit](../how-the-tools-fit.md#gas-city).

Without Gas City or without a city, the view shows [the steps to set it up](../integrations.md#the-setup-page-of-a-tool).

![A task that no agent starts on](../../public/screenshots/gas-city-stuck.webp)

## The overview

The overview answers three questions, always in the same order:

1. **What needs you?** Questions and mail for you, and agents or orders that are stuck or failing. When there is nothing, this is one short line.
2. **What runs now?** A map of the city: a street for each project, and a house for each agent. Lit windows mean that the agent works on the issue next to it. A stuck, failing or paused agent has a mark, and its state in words.
3. **What was finished?** The issues closed in the last 12 hours, also counted per hour and per project. If the activity log of the city does not go back that far, the overview shows for how many hours it does.

Below the map, **Usage** lists city totals and an estimated breakdown across live sessions. Gas City reports aggregate totals only, so the per-session figures are estimates.

### Spend guardrails

Gas City itself does not enforce a spending limit. Inside the **Usage** card on the Overview tab, BeadSpec+ provides a **Daily spend cap** guardrail:

- Click **Set cap** to enter a daily USD limit and view a live usage progress bar (`ok`, warning at `≥ 80%`, and exceeded at `≥ 100%`).
- When the cap is approached or reached, an alert banner offers a one-click **Suspend city** action.
- Enable **Auto-suspend city when daily cap is reached** to let BeadSpec+ run `gc suspend` automatically once per day while the app is open (always set a hard budget limit with your model provider too).

## Before you start a city

**Create a city…** asks for a folder, a template and the coding tool, shows the command and runs `gc init`. Files that are already in the folder are kept. **Add an existing city…** puts the folder of a city on the list and starts it. Both are in the setup steps and later in the tab **Computer**.

**A background service is installed.** `gc init`, `gc register` and `gc start` install and enable it, so that agents go on without an open terminal and after a restart. On Linux it is the systemd user unit `gascity-supervisor`, and Gas City also lets the services of your user run after you log out. On macOS it is a launchd service. You can [remove it](#the-tab-computer) later. If the service already runs with older settings, creating or adding a city restarts it, which interrupts the agents of every city on the computer.

**Agents run commands without asking.** Gas City starts Claude Code and Codex that way unless you change it, and Codex without its sandbox (`permission_mode = "unrestricted"`). An agent can then change everything that you can change on that computer. See [Keep the Codex sandbox](#keep-the-codex-sandbox).

**The model must be one that your account can use.** With another one, the agent starts and looks idle, but never begins. For Codex, choose it in the city’s `city.toml`:

```toml
[providers.codex]
base = "builtin:codex"

[providers.codex.option_defaults]
model = "a-model-of-your-account"
```

**Agents cost money while they work.** Gas City has no built-in spending limit; use BeadSpec+’s [Spend guardrails](#spend-guardrails) for a daily auto-suspend cap while open, and set a hard budget limit with your model provider.

## Find out what is running

Open **Health** in a local city. Most reports need a running city; **Doctor** and **Trace** also work while it is off. Start with **Readiness** if an agent will not start, or **Services** if a background process stops answering. A service can be checked and restarted individually, and its address opens in the browser. **Database maintenance** shows the last run and asks before starting garbage collection. The reliability report groups session outcomes.

**Doctor** runs the checks of `gc doctor` and lists each problem with its advice. A single check can be run again. **Repair…** asks first, because a repair can overwrite settings or delete files. Packs can add checks of their own, which are scripts, so nothing runs before you choose it. On a city that is off, the checks can start its databases. **Storage** below it shows which database holds which data.

**Trace** shows what the city decided about its agents and why, filtered by time, agent, kind and reason. **Start tracing…** records more about one agent and always ends after the chosen time.

Under **Agents**, expand **Session and tools** to see a worker’s skills and MCP servers or change its provider. **Start a session** starts an agent or a provider, with an optional title, first message, short name, model and permission mode. Session details let you rename a session, keep it awake or change its permission mode. Check the provider’s permission settings before granting more access. **Create an agent** asks for a name, a provider and instructions. Tick **Start paused** to read the finished instructions with **Show its instructions** before the agent takes work. A reminder that waits for an agent, or could not be delivered, is listed below the agent.

In **Rigs**, **Add a project** takes a folder on this computer or an `https` git address. The name, the start of the issue IDs, the main branch and the packs can be chosen first, and a folder can be added as a paused rig. **Change this rig** has the settings for later: main branch, prefix, folder, database and removal. It can also restart all agents of the rig, which stops their sessions.

**Waits & loops** lists what each session waits for and when a reminder expires. **Continue now** ends a wait early, and **Cancel wait** removes it, so that the session is no longer woken by it. Ended loops stay in the list with the reason. **Retry** starts such a loop again with the same formula and check. To start a new loop, open **Agents → Session and tools → Start a loop**, choose a formula and supply any required inputs. Inputs appear on the local command line, so keep secrets out of them. The default is manual review with up to five iterations. Open **Gate, iteration limit and triggers** to set a different limit, choose a condition or hybrid gate, specify the timeout and its action, or wait for an event. Review any scripts before allowing automatic execution. For a loop waiting on a manual decision, approve the result, ask for another iteration or stop the loop. Each operation names the target and needs confirmation.

**Formulas** lists the workflows available to a city or rig. **Preview and start** asks for the inputs and shows the steps. **Start** then gives them to an agent. **Create work items** creates the steps without choosing an agent, and agents that look for open work can take them. Both can cost money. **Show runs** lists the latest runs of a formula.

Formulas of the city can be created, edited, checked for errors and deleted. The editor checks the original again before saving. Two simultaneous saves can still race. Formulas of packs and rigs are read-only here.

**Convoys** follow a group of issues. **Create convoy** sets the target branch, the merge method, the owner and who gets mail at the end. It is also in the menu of an issue and of several selected issues. No agent starts because of a new convoy. **Issues without an agent** lists open issues of convoys that no agent has, and **Send** gives them to one.

In WSL, open a project in the target distribution to discover its cities and rigs. Live local supervisor controls are unavailable over WSL and SSH. **Remote cities** lists the contexts of `gc` on this computer, and can add one, make it the default and remove it. It shows the status of a city and can pause and resume it. All settings of Gas City 1.5 work: a credential command, a credential provider, a grant command, `ca_file`, `tls_server_name`, `timeout` and `insecure_skip_verify`. A plain `http://` address works only for this computer, for example for a tunnel. If a setting cannot be used, its name is shown with the reason. Confirm the city, address and program each time a helper runs. Read the full command in the local `contexts.toml` first, because it runs in a shell with your rights, as in `gc`. On Windows it must be the absolute path of an `.exe` file with simple arguments. Tokens stay in the native client. With `insecure_skip_verify`, the certificate is not checked, and another computer can pretend to be the city. Use a private `ca_file` instead.

### Provider settings and extensions

**Health → Providers** shows which coding tools are installed and signed in. **Sign in** opens the sign-in of Claude Code, Codex, Gemini and others in your terminal. **Check again** asks them anew. **Change defaults** sets the model, the effort and the permission mode that new sessions start with, and warns about modes that run commands without asking. Keys for a provider belong in the file `secrets.env` of the Gas City folder, not in `city.toml`. The page shows how to create it.

You can create a provider based on an existing one, rename its label or remove a custom provider. Choose **New custom provider** or **Edit launch settings** to set the executable, ACP executable, arguments and environment. Enter one argument per line. Blank fields leave settings alone. Environment entries merge by name. Keep secrets out of these fields.

Under **Packs → Registries**, adding or removing a registry changes settings across this computer. Gas City reads the list before it is saved. [Gas City Packs](./packs.md) describes private repositories, publish requests and the account at the registry.

### Settings of a city

**Settings** shows the runtime, the event log, the storage, the patches and the origin of each value. For a city on this computer, choose **Change…**. BeadSpec+ tries the change in a copy, lets Gas City check it, shows the difference of the files, and saves it after you agree. A setting that the installed version of Gas City does not have is refused. **Undo** takes back the last change.

- **Runtime:** where sessions run, such as tmux, processes, ACP or Kubernetes, and the time limits. Stop the city before you change the runtime, because running sessions stay in the old one.
- **Event log:** the program or file for events, when a new file starts, and how long old files are kept. The copy of the event log needs a version of Gas City that is newer than 1.5.3.
- **Storage:** the store of the beads, and a separate store for sessions, mail, orders and nudges. It can be changed only while the city is stopped. A change of the settings moves no data. After you choose a separate store, the city does not start until you run **Move the state now…**. Gas City cannot move the state back.
- **Patches:** changes to single settings of an agent, rig, provider, permanent session or GitHub monitor, also when it comes from a pack. You can add, change and remove them. Of environment variables, only the names are shown. Set their values in the file.
- **Where values come from:** the file, pack or patch behind each value of an agent, rig or provider.

**Health → GitHub PR monitors** queries all configured pull request monitors. Review failures before creating repair beads. Confirmation applies to the whole selected monitor, including results hidden by search.

Use the Gas City CLI for extension-specific setup beyond the [chat controls](./gas-city-chat.md).

## Send work to a city

**Send to Gas City…** hands issues to an agent. You find it:

- in an OpenSpec change, under **Linked issues**, for all issues of the change
- in the menu of an issue (right click, or `.`), and in the menu for several selected issues

The project must be a rig of a city that is running on this computer. For a project over SSH, run `gc sling` on that computer.

![Sending the issues of a change to a city](../../public/screenshots/gas-city-send.webp)

Choose a workflow formula to attach its steps to the issues, or keep the agent default. Fill in any required inputs. The dialog shows which issues are sent.

| Shown as | Meaning |
|---|---|
| **Can start now** | An agent can take it as soon as it has room. |
| **Starts after …** | It is sent now and stays in the queue until the issues before it are closed. If one of those is not sent, the dialog says so. |
| **Not sent** | No agent would take it: it is closed, already taken, put off, marked as blocked, waits for your answer, or is a group. The issues inside a group are listed instead. |

Before you confirm, check the part below the agents: **the agents work with your account at the model provider, and every issue can cost money.** The permission mode and the effort shown there are the defaults of the provider. An agent can have its own settings, which Gas City does not report. If the agent, the rig or the city is paused, the issues are kept, but no work starts.

**Commands** shows the same as `gc` commands. BeadSpec+ sends the requests to the Gas City service itself.

BeadSpec+ first groups the issues in a convoy, then sends them one after another. Each issue is checked again right before it is sent. **Stop** finishes the issue under way and leaves out the rest. If Gas City does not answer in time, the issue is marked as **Not certain**, and BeadSpec+ looks up what has arrived before it sends anything again.

Afterwards the dialog shows which issues are taken, in progress or done, and looks again every 10 seconds. You can close it; the convoy stays in the **Convoys** tab. **Sent** means that Gas City has the issue, not that an agent works on it.

An issue that was sent cannot be called back from BeadSpec+.

## Look into a session

Click the name of an agent on the map in **Overview**, or **Look at the session** in **Agents**. Activity and sessions listen for live updates. Periodic snapshots keep the terminal current and cover interruptions to the stream. The session window shows the following details.

- **Conversation:** what was said, by you, by Gas City and by the agent. Long texts are folded. **Show older messages** adds earlier parts.
- **Terminal:** the last lines of its terminal, and **Open its terminal**, which opens it in your terminal program.
- **Helpers:** what the agent’s own helpers were told and answered, if its coding tool records them.
- The model, the effort and the permission mode of this session, as far as Gas City reports them.

Looking does not disturb the agent. A message in the field below does reach it: the agent reads it when it is ready, or at once if you tick **Interrupt what it does now**. A message to a sleeping agent wakes it. **The agent answers with your account at the model provider, which can cost money.** An agent that asks for permission gets its answer in **Needs you**.

![The session of an agent](../../public/screenshots/gas-city-session.webp)

The menu with three dots has the rest:

| Entry | What happens |
|---|---|
| **Stop what it does now** | The agent ends the step it is in and waits for a message. The session stays open. |
| **Put to sleep** | The agent stops. The conversation is kept, and the agent can be woken. |
| **Wake** | The agent starts again. It continues its conversation if its provider supports that. |
| **Restart** | The agent stops at once. Gas City starts it again within a minute. It continues the conversation if its provider supports that, and otherwise begins a new one. |
| **Start over** | The agent stops and starts again with an empty conversation. Its name, its issue and finished work are kept. |
| **End conversation** | The agent stops, and the conversation cannot be opened again. Finished work is kept. |

## Control a city

| What | Where | Effect |
|---|---|---|
| **Pause** an agent, a rig or the city | **Agents**, **Rigs**, menu next to the name of the city | Agents finish their current work and take nothing new. Agents of a pool can only be paused together. |
| **Resume** | The same places | Agents take waiting work again. |
| **Reload settings…** | Menu next to the name of the city | Gas City reads its settings again. Open sessions go on with their old settings. **Reload settings and restart sessions…** restarts the ones whose settings changed, also in the middle of a step. |
| **Stop city** | Menu next to the name of the city | All agents stop at once, also in the middle of a step, and so do the databases of the city. Issues and conversations are kept. The city no longer starts together with Gas City. |
| **Start city** | The message in a city that is off | Agents start and take waiting work without asking. If Gas City itself is off, every registered city starts too. |

Pausing happens at once and can be undone. Everything that lets agents work again, or that stops them in the middle of something, asks first and shows the `gc` command.

In **Mail** you can answer a message, mark it as read and write to an agent that has a session. Open the thread to see related messages. You can archive or permanently delete a message addressed to you. **Select** archives several at once. A sent message cannot be taken back.

These buttons need a city that runs on this computer. For a city over SSH, BeadSpec+ shows the commands instead.

## Orders and workflow runs

Choose **Show order history** on an order to check past exit codes, durations and errors.

**Orders** shows when each order on a clock runs in the next 24 hours, its last result, and orders that are off. The times are calculated from the schedule and the clock of this computer.

- **Run now** starts an order outside its schedule. It asks for the arguments that the order declares. Others can be added as `name=value`. A script runs on this computer with your rights, and BeadSpec+ shows what it wrote. A formula gives work to an agent, which can cost money.
- **Turn off** and **Turn on** are in the menu of an order. Gas City notes this in `city.toml`. An order that is turned on can run right away if it missed a time.

In **Overview**, **Steps** below a workflow run shows how far it is and which agent works on a step. **Cancel run** cancels the unfinished steps for good. An agent that works on one already may continue. Each run shows its tokens and its estimated cost, or that the cost is not known. Gas City reports the cost only for agents whose usage it can read.

Leftovers can be cleaned up in four places: **Clean up** below the steps of a run, **Clean up after an issue** in **Convoys**, **Clean up old records** in **Orders**, and **Find leftover databases** in **Health → Database maintenance**. The first step only shows what would be removed. Deleting is a second step with its own question.

## Run any gc command

**All commands** lists the 216 commands in the help of `gc` 1.5.3, in groups and with search. Each one has a form for its values and options, the text of its help, and a label that says what it can do:

| Label | Meaning | What happens |
|---|---|---|
| Only reads | Changes nothing | Runs at once, if the city is running |
| Changes something | Changes files or settings | Asks first |
| Can cost money | Agents may start to work | Asks first |
| Leaves this computer | Sends something to another service | Asks first |
| Cannot be undone | Deletes, overwrites or stops something | Asks first |

The question shows the complete command, the folder and computer where it runs, and what is known about its effects. A command that asks questions or never ends opens in your terminal. **Open in terminal** does the same with any other command.

Commands that packs add to a city, such as `gc dolt status`, are read from that city and are in the same list. BeadSpec+ cannot tell what the script of a pack changes, so it asks before each of them, except for five commands of the Dolt pack that only read.

Exceptions:

- **15 commands for agents**, such as `gc hook`, only work in the session of an agent. They are hidden until you switch them on, and BeadSpec+ shows the command and does not run it.
- **Options that take a password or token** are not offered, because other programs on the computer can read them. Enter them in a terminal.
- **Internal commands** that `gc` leaves out of its own help are not listed.

If another version of `gc` is installed, a notice says so. **Complete help** in a form shows the help of the installed version.

## Agents that do not get on

Gas City shows an agent as active or idle, also when it makes no progress. BeadSpec+ lists the task of such an agent once, in the overview of the city and in **Needs you**:

| What you see | When |
|---|---|
| **… is not picked up** | The task was given to an agent. The agent has been running for 3 minutes without claiming it, or it stopped at least twice in the last 15 minutes without claiming it. |
| **… does not get finished** | An agent has claimed the task, but stopped at least twice in the last 15 minutes before it was done. |

Tasks that are blocked, put off or not given to an agent are left out. So is an agent that works on something else or waits for your permission. If several tasks wait for the same idle agent, only the oldest is listed.

Each entry names the likely causes and what to do. A cause is marked **found in the data** only if Gas City or the agent’s own mail says so. All others are **possible**.

| Cause | How to tell | What to do |
|---|---|---|
| The account cannot use the model, or the tool is not signed in | `gc session peek <id>` shows an error | Choose another model, or sign in |
| The agent asks something in its terminal, such as “Hooks need review” in Codex | `gc session attach <id>` shows the question. Gas City does not report it. | Read the hooks before you trust them. Trusted hooks can run outside the sandbox. |
| The Codex sandbox keeps `bd` from opening the Beads database | `gc hook` answers `no_work`, although the task is there | Add the rules for gc and bd |
| The Codex sandbox makes `.git` read-only | The agent sends “BLOCKED” mail after each start | Add the rules for `git add` and `git commit` |

Mail with the same sender and subject is shown as one message with a count. The earlier texts are below the newest one, and **Mark all as read** covers all of them.

## Keep the Codex sandbox

Set `permission_mode = "auto-edit"` under `[providers.codex.option_defaults]` in `city.toml`. Codex then runs in its `workspace-write` sandbox and never asks. In our run, agents could not read their tasks or commit in it until these rules were in `~/.codex/rules/default.rules` (or in `rules/` in the agent’s `CODEX_HOME`):

```python
prefix_rule(pattern=["gc"], decision="allow")
prefix_rule(pattern=["bd"], decision="allow")
prefix_rule(pattern=["git", "add"], decision="allow")
prefix_rule(pattern=["git", "commit"], decision="allow")
```

What this still allows:

- Commands that match a rule run **outside the sandbox**, with all your rights.
- `gc` and `bd` can start other programs and change other projects of the city.
- `git commit` runs the Git hooks of the project.

The sandbox still limits every other command, which helps against accidents. It does not stop an agent that deliberately works around it.

A rule only helps if **every part of a chained command** has one. In our run, `git add … && git commit …` worked, but the same with `git status` at the end, or a `test` before it, stayed in the sandbox and failed. If an agent keeps failing, tell it in its instructions to run `git add` and `git commit` on their own.

::: info What this is based on
We saw these causes and tried these rules on Linux only, with Codex 0.180 and Gas City 1.5.3. Other versions, systems and coding tools can behave differently. What is said about macOS comes from the source code of Gas City.
:::

## The tab Computer

This tab is about everything that the cities of a computer share. Without a city, open it with **Background service, accounts and usage reports** below the setup steps.

- **Background service** shows whether the service runs, its address and its log. It can be started, stopped, reloaded, installed and uninstalled. **Stopping or uninstalling it ends the agents of every city.** Your issues stay. If uninstalling is refused because the service does not answer, start it and try again.
- **Cities** lists all of them. **Forget…** takes a city off the list, stops its agents and leaves its folder and the service.
- **Accounts of hosted services** lists the services that have a saved sign-in. **Sign in…** opens your terminal and browser, so BeadSpec+ never sees the key. A city on your own computer needs no account.
- **Usage reports** shows whether Gas City reports which commands are used, and switches that on or off. Commands that BeadSpec+ runs are not reported.

On Linux, services of your user may still run after you log out. If nothing else needs that, switch it off with `loginctl disable-linger`.

## Spend guardrails

In the **Usage** panel of the Gas City overview, you can set a daily spend cap in USD per city:

- A progress bar highlights **warning** (`>= 80%`) and **exceeded** (`>= 100%`) states with remaining or over-budget amounts and a one-click **Suspend city** button.
- Switch on **Auto-suspend city when daily cap is reached** to have BeadSpec+ run `gc suspend` once per calendar day if the cap is reached while the app is open (Gas City itself has no native spend cap).

## WSL cities

On Windows, Gas City projects inside WSL (`wsl://` or `\\wsl.localhost\...` UNC paths) run `gc` directly inside the target WSL distribution via `wsl.exe --exec` with privacy environment variables applied and clear guidance if `gc` is missing from the distribution's `PATH`.
