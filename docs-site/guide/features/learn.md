# Learn

Learn explains the tools that BeadSpec+ works with, and lets you try them on a made-up project. It works offline, and none of the tools has to be installed.

Open it with **Learn what each tool does** beside the issue list while no issue is open, with **Learn** in the help, or from the command palette. The button **Introduction** in the views OpenSpec, Gas City, Code flows and Issue tracker opens the introduction to that tool.

![An introduction: one step on the left, BeadSpec+ with the sample project on the right](../../public/screenshots/learn.webp)

## What each tool does

The first page has one line per tool: what it does and what it stores. Open a line for an example, what the tool does not do, and whether you need it.

**How they work together** follows one piece of work from the plan to the finished code. Choose the tools you use: only Beads, Beads and OpenSpec, or also Gas City. Every step says under **Where to check** which tool holds the current state, and what is copied or linked from one tool to the other. The arrows of the picture show the direction, and say which steps are done by a person and which are automatic.

**What does not happen automatically** lists steps that are often expected to be automatic, but have to be done by a person.

The developer wording is also [in this guide](../how-the-tools-fit.md).

## Introductions

| Introduction | You learn to | Steps |
|---|---|---|
| Beads | Read an issue, see what blocks it, claim it and close it | 8 |
| OpenSpec | Read a plan, review its requirements, follow it into Beads | 7 |
| Coding agents | Give an agent a clear issue, connect it to BeadSpec+, and check what it calls done | 5 |
| Gas City | See which agent works on what, answer its question, know what it costs, how to stop it, and what to look at when you start a real one | 8 |
| Jira and other trackers | See which outside issue belongs to which bead, where the two disagree, and what has no copy | 5 |
| GitNexus | Follow a path through the code and look up what depends on a function | 7 |

Each step says what you see and why it matters, outlines the place, and asks you to do one thing. The step is marked as done when you have done it. The last step asks you to find something without the outline; **Show me where** gives it to you.

- The numbers at the top go to any step. **Start step again** resets the sample.
- You can close Learn at any time. **Go on** in the list takes you back to the step where you stopped.
- `F6` moves between the steps and the sample.

Before you start a real Gas City, read [Before you start a city](./gas-city.md#before-you-start-a-city).

The sample is a second BeadSpec+ inside the window, with the invented project Harbor. It cannot reach your projects, and it starts no agents.

## Open the sample project

**Try the sample project** opens Harbor in the whole window, without the steps of an introduction. You find it on the project page of the setup, on the page that is shown while no project is open or when a project cannot be opened, and in the command palette.

A bar at the top says that this is the sample. **Back to my project** closes it, and **Start again** resets it. Nothing is saved: every opening starts with the same data. `F6` moves between the bar and the sample.

## Two wordings

**Project manager** and **Developer** at the top change the wording without leaving the step. The wording for project managers is about progress, and has no commands and no introduction to GitNexus. Learn starts with the role from [Settings](./settings.md); choosing another wording here changes only Learn.
