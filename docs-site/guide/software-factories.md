# Software Factories

A **software factory** is a repeatable engineering pipeline where written specifications, a durable task dependency graph, autonomous coding agents, and human verification checks work together on plain repository files instead of living inside ephemeral chat threads.

![BeadSpec+ Learn — Software factories and tool overview](../public/screenshots/learn.webp)

## Why you need a software factory

Ad-hoc AI chat prompts work well for a single isolated edit. They break down as soon as you build real software across multiple tasks, sessions, or agents:

1. **Chat threads lose state.** When a session ends, crashes, or hits a context limit, nobody knows which edge cases were decided, which subtasks are done, or what still blocks release.
2. **Parallel agents collide.** Without atomic claiming and explicit blockers, two agents (or an agent and a developer) edit the same subsystem or build on unfinished assumptions.
3. **Requirements drift silently.** Without a written spec and requirement traceability, code passes superficial checks while missing agreed behavior.
4. **Human checkpoints get buried.** When an agent needs a product decision, a permission, or a fix for a stuck loop, terminal output hides it until hours are wasted.
5. **Token burn goes unmeasured.** Without attributing token usage and USD spend to issues and specs, expensive stalled specs look identical to quick, efficient wins.

A software factory solves these problems by putting **plans, dependencies, agent handoffs, review turns, and checks** into durable, versioned files inside your project.

## The six stages of the factory line

![BeadSpec+ First Setup — Why a software factory and how the six stages connect](../public/screenshots/first-setup.webp)

1. **Plan ([OpenSpec](https://openspec.dev)):** Write down why something changes, the exact requirements and scenarios, and a numbered task list in Markdown.
2. **Split & order ([Beads](https://github.com/gastownhall/beads)):** Import tasks into durable issues and link what blocks what so the graph automatically computes what is **Ready**.
3. **Claim & execute ([Gas City](https://gascity.com) or your coding agent):** A developer or an autonomous agent atomically claims an unblocked issue and works inside an isolated worktree.
4. **Analyze impact ([GitNexus](https://www.npmjs.com/package/gitnexus)):** Inspect call graphs, execution flows, and blast radius before changing shared code.
5. **Verify & review:** Run tests, check requirement coverage, iterate through the turn-based **Agent Review Loop**, and close issues to unblock downstream tasks.
6. **Follow & steer (BeadSpec+):** Track **Progress**, answer human checkpoints in **Needs you**, monitor **Costs**, and pause or redirect agents without juggling terminals.

## How BeadSpec+ supports your software factory

BeadSpec+ does **not** lock your project into a proprietary database or hosted SaaS. Every underlying tool stores plain files in your repository and continues working from the CLI even when BeadSpec+ is closed.

| Factory layer | Underlying open tool | What BeadSpec+ adds |
|---|---|---|
| Written plans & specs | [OpenSpec](https://openspec.dev) | [OpenSpec Browser & Review Loop](./features/openspec-browser.md), inline selection comments, worktrees, spec coverage, and budgeted task context packs |
| Durable work graph | [Beads (`bd`)](https://github.com/gastownhall/beads) | [Unified Work views](./features/views.md), [Kanban Board](./features/views.md), [Dependency Graph](./features/dependency-graph.md), Dolt sync, and orphan cleanup |
| Multi-agent execution | [Gas City (`gc`)](https://gascity.com) | [City map & supervision](./features/gas-city.md), [Packs](./features/packs.md), spend guardrails, and [Slack/Discord chat](./features/gas-city-chat.md) |
| Code intelligence | [GitNexus](https://www.npmjs.com/package/gitnexus) | [Code flows, symbols, and blast-radius impact](./features/gitnexus.md) locally and over SSH |
| Human checkpoints | Beads + Gas City + OpenSpec | [Needs you](./features/needs-you.md) inbox sorted by downstream impact |
| Spend & ROI visibility | Gas City + Agent runs + Local logs | [Cost Analysis](./features/cost-analysis.md) showing pricey/stalled specs vs token-efficient quick wins |
| Shared agent memory | [Ruflo](https://github.com/ruvnet/ruflo) (optional) | [Memory browser](./features/ruflo-memory.md) with pluggable shared-memory CLI support |
| Remote & headless access | Local, WSL, SSH, Web View | [Projects & Environments](./features/projects.md) and loopback [Web View & CLI `--server`](./features/web-companion.md) |

## Next steps

- Not sure if you need this yet? Take the honest 5-question [Do I need a software factory?](../fit-check.md) check
- Want to click around first? [Try the browser simulation](../demo.md)
- Ready to run it locally? [Install or Build BeadSpec+ from Source](./installation.md)
- Deep dive: [How the Tools Fit Together](./how-the-tools-fit.md) and [All Integrated Tools](./integrations.md)
