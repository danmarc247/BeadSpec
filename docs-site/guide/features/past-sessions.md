# Past Sessions

Coding agents keep a history of their sessions: what they were asked, what they answered and what they did. BeadSpec+ can search these histories with [CASS](https://cass-tool.com/) (Coding Agent Session Search), a separate program.

The search is optional and off at first. While it is off, BeadSpec+ has no tab for it and does not call CASS. It is written for CASS 0.12, from its public documentation. It was tested only with a simulated CASS. The real program has not been run, so some parts may work differently.

## What it is for

| Tool | What it keeps |
|---|---|
| Beads | The work, who does it and what it waits for |
| OpenSpec | What was agreed |
| GitNexus | How the code is connected |
| CASS | What was said and tried on the way |

Use it to find out how a similar problem was solved, why something was decided, or what an agent tried before its work stopped. With one agent and a short history, the history of the agent itself is usually enough.

## What CASS reads

- **All projects:** CASS reads the sessions of all agents that it supports on the computer, also from projects that are not in BeadSpec+.
- **Private texts and secrets:** sessions can contain everything that was typed, pasted or printed in them. CASS normally replaces secrets of known kinds in its index. Other secrets stay readable there, and all of them in the original sessions and in the copies that CASS keeps.
- **Place:** the index is in a folder of CASS on the same computer, on Linux `~/.local/share/coding-agent-search`.

BeadSpec+ shows what CASS finds. It does not store texts of sessions, does not write them to its log and does not offer them over the [MCP server](../mcp-server.md).

## The licence

CASS has the MIT licence with an added restriction: OpenAI, Anthropic, their affiliates and everyone acting for them have no right to use it. Giving them access to CASS also breaks the licence. The licence does not say whether it covers a coding agent of these companies, such as Claude Code or Codex, that runs CASS for you. BeadSpec+ cannot answer this. [Read the licence](https://github.com/Dicklesworthstone/coding_agent_session_search/blob/main/LICENSE) before you install CASS.

BeadSpec+ does not contain, download or install CASS.

## Set it up

1. Open **Settings → Coding agents** and switch on **Search past sessions**. A guide opens.
2. Read what CASS does, what it reads and its licence. The search is switched on after you confirm the licence.
3. Install CASS with one of the commands that the guide shows, and select **Look again**. CASS has to be where the project is: on this computer, inside WSL or on the SSH host.
4. Select **Read all sessions**, or run `cass index --full` in a terminal. With a long history this can take many minutes.

If CASS is installed but not found on this computer, enter its path below the switch.

## Search

Open **Past sessions**, enter words and press `Enter`. Words in quotes have to be next to each other. The search looks at sessions of the open project first. Sessions that ran in another folder, such as a Git worktree, count as another project: choose **All projects** to include them. Results can also be limited to one agent or a period.

Select a result to read the part of the session around it. **Named in this part** lists the issues of the project and, if the Git and code views are on, the commits that this part names. Select one to open it.

An issue and an OpenSpec change have a section **Past sessions**. It searches for their name when you open it.

BeadSpec+ never updates the index automatically. If newer sessions may be missing, a line above the results says so and offers to read all sessions again.

## Switch it off

Switch off **Search past sessions** in **Settings → Coding agents**. CASS and its index stay on the computer. To remove them, follow the documentation of CASS.

## Gas City

The registry of Gas City has a pack named `cass`. It gives the agents of a city instructions for searching with CASS and does not contain CASS. BeadSpec+ does not add it to a city.
