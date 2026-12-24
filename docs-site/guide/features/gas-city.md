# Gas City

[Gas City](https://docs.gascity.com) runs several coding agents and hands them issues. BeadSpec shows its cities, agents and mail, and changes a city only when you answer something in [Needs you](./needs-you.md), change its [packs](./packs.md) or set up the [chat from Slack or Discord](./gas-city-chat.md). For what it does next to the other tools, see [How the Tools Fit](../how-the-tools-fit.md#gas-city).

Without Gas City or without a city, the view shows [the steps to set it up](../integrations.md#the-setup-page-of-a-tool).

![A task that no agent starts on](../../public/screenshots/gas-city-stuck.webp)

## Before you start a city

**A background service is installed.** `gc init`, `gc register` and `gc start` install and enable it, so that agents go on without an open terminal and after a restart. On Linux it is the systemd user unit `gascity-supervisor`, and Gas City also lets the services of your user run after you log out. On macOS it is a launchd service. To [remove it](#remove-the-background-service) later, two commands are enough.

**Agents run commands without asking.** Gas City starts Claude Code and Codex that way unless you change it, and Codex without its sandbox (`permission_mode = "unrestricted"`). An agent can then change everything that you can change on that computer. See [Keep the Codex sandbox](#keep-the-codex-sandbox).

**The model must be one that your account can use.** With another one, the agent starts and looks idle, but never begins. For Codex, choose it in the city’s `city.toml`:

```toml
[providers.codex]
base = "builtin:codex"

[providers.codex.option_defaults]
model = "a-model-of-your-account"
```

**Agents cost money while they work.** We found no spending limit in Gas City, so set one with your model provider.

## Agents that do not get on

Gas City shows an agent as active or idle, also when it makes no progress. BeadSpec lists the task of such an agent once, in the overview of the city and in **Needs you**:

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

## Remove the background service

Stop every city, then remove the service. This ends all agents on this computer. Your issues stay.

```bash
gc stop ~/my-city
gc supervisor uninstall
```

If the second command is refused because the supervisor does not answer, run `gc supervisor start` and try again. `gc unregister` only takes a city off the list and leaves the service.

On Linux, services of your user may still run after you log out. If nothing else needs that, switch it off with `loginctl disable-linger`.
