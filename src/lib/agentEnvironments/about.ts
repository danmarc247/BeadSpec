import type { ToolFacts } from '../toolFacts/types'
import type { EnvironmentId, SourceLink } from './types'

/**
 * What each environment is, in the form of src/lib/toolFacts/, so that the help and the first
 * setup can show it too. What works with it is in facts.ts, one claim at a time.
 *
 * Read in docs and source code on the date in facts.ts, not tried in a running copy.
 */
export interface EnvironmentAbout extends Omit<ToolFacts, 'id'> {
  readonly id: EnvironmentId
  /** Where the text about storage comes from. */
  readonly storesSources: readonly SourceLink[]
}

const NOT_NEEDED = {
  manager: 'No. Agents run without it, and BeadSpec+ does not need it.',
  developer: 'No. Agents also run in a normal terminal, and BeadSpec+ does not need it.',
} as const

const MISSING = 'Nothing is missing. If you want to try it, follow the setup steps on its page.'

export const ENVIRONMENTS_ABOUT: readonly EnvironmentAbout[] = [
  {
    id: 'herdr',
    name: 'Herdr',
    needed: false,
    summary: 'Keeps coding agents running and shows which ones are working or waiting for you.',
    stores: {
      manager: 'How your windows are arranged, and its settings. Issues and plans stay in the project.',
      developer: 'In the terminal: its layout, in `~/.config/herdr/session.json`. The desktop app: its settings, in `~/.config/herdr-app`; its core keeps the terminals, in `~/.local/state/herdr-core` on Linux and macOS. Issues and plans stay in the project.',
    },
    storesSources: [
      { label: 'Herdr source: saved sessions', url: 'https://github.com/herdrdev/herdr/blob/fc0f99a/src/persist.rs' },
      { label: 'Herdr desktop app source', url: 'https://github.com/herdrdev/herdr-app/blob/3178841/src/main.rs' },
      { label: 'herdr-core source: folders', url: 'https://github.com/herdrdev/herdr-core/blob/b7a5ad1/crates/herdr-core/src/paths.rs' },
    ],
    details: {
      use: {
        manager: 'Developers start several agents in it and see which one waits for an answer. The agents go on when the window is closed.',
        developer: 'You start agents in panes or spaces and see which one waits for you. They go on running when you close the window. There are two separate programs: Herdr in the terminal, and the Herdr desktop app.',
      },
      example: {
        manager: 'Maya has an agent on the reservation search and one on the tide table import. Herdr shows that the second one waits for an answer. In BeadSpec+ both issues are in progress.',
        developer: 'One agent works on `harbor-9k2.3`, another on `harbor-4fd`. Herdr shows that the second one waits for an answer. BeadSpec+ shows both issues in progress once the agents have claimed them.',
      },
      limits: {
        manager: 'Without add-ons it shows no issues or plans. “Idle” means that an agent is waiting. Its issue may not be finished.',
        developer: 'Without add-ons it shows no issues or plans. The two programs share neither agents nor add-ons. “Idle” means that an agent is waiting. Its issue may not be finished.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
  {
    id: 'openchamber',
    name: 'OpenChamber',
    needed: false,
    summary: 'An app for working with coding agents. It is built on OpenCode and can also use Claude.',
    stores: {
      manager: 'Its settings, sign-ins, project settings and its own plans. These plans are not those of OpenSpec. Issues and OpenSpec plans stay in the project.',
      developer: 'Settings, sign-ins, project settings and its own plans, in `~/.config/openchamber`. These plans are not those of OpenSpec. Its docs do not say where conversations are kept. Issues and OpenSpec plans stay in the project.',
    },
    storesSources: [
      { label: 'OpenChamber docs: environment', url: 'https://github.com/openchamber/openchamber/blob/8cab505/packages/docs/content/docs/environment.mdx' },
    ],
    details: {
      use: {
        manager: 'Developers talk to agents in it, on the desktop, in a browser or on a phone.',
        developer: 'You work with OpenCode, and with Claude through OpenCode, on the desktop, in a browser, in VS Code or on a phone.',
      },
      example: {
        manager: 'An agent of Maya repairs the tide table import in OpenChamber. In BeadSpec+ you see that the issue is in progress, and later that it is closed.',
        developer: 'An agent claims `harbor-4fd` in OpenChamber. If the assignee is its OpenCode session, **Open in** on that issue leads back to the session.',
      },
      limits: {
        manager: 'Without an add-on it shows no issues from Beads. “Idle” there does not say whether the work succeeded.',
        developer: 'It ignores the MCP servers and hooks of your Claude Code, so set up OpenCode instead. It shows no issues from Beads without an add-on. “Idle” there does not say whether the work succeeded.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
  {
    id: 't3code',
    name: 'T3 Code',
    needed: false,
    summary: 'A free app for running coding agents side by side, on your computer or phone.',
    stores: {
      manager: 'Your conversations with the agents, and its settings. Issues and plans stay in the project.',
      developer: 'Threads and settings, in `~/.t3/userdata`; the threads are in `statev2.sqlite` there. Issues and plans stay in the project.',
    },
    storesSources: [
      { label: 'T3 Code docs: threads', url: 'https://github.com/pingdotgg/t3code/blob/38ca15979313b1e4369a968dd1b8f9e88276ad22/docs/user/thread-migration.md' },
    ],
    details: {
      use: {
        manager: 'Developers give each task to an agent in a conversation of its own, and can follow it from a phone.',
        developer: 'You start a thread for each task and choose the agent, such as Claude Code or Codex. You can follow the threads from a browser or a phone.',
      },
      example: {
        manager: 'Maya opens the issue about the tide table import in BeadSpec+ and chooses **Open in**. T3 Code shows a draft that names the issue. She reads it and sends it.',
        developer: 'On `harbor-4fd` you choose **Open in**, then T3 Code. A draft names the issue. Nothing is sent until you send it.',
      },
      limits: {
        manager: 'It shows no issues or plans. Keep BeadSpec+ open next to it.',
        developer: 'It shows no issues or plans. Its own list of MCP servers does not reach Pi. The link that opens a draft is not in its user docs, so an update could change it.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
  {
    id: 'paseo',
    name: 'Paseo',
    needed: false,
    summary: 'A free app for running several coding agents and following them from your computer or phone.',
    stores: {
      manager: 'Your conversations with the agents, and its settings. Issues and plans stay in the project.',
      developer: 'Agents and conversations, in `~/.paseo/paseo.db`. New worktrees go to `~/.paseo/worktrees`, unless you choose another place. Issues and plans stay in the project.',
    },
    storesSources: [
      { label: 'Paseo source: data model', url: 'https://github.com/getpaseo/paseo/blob/2418ed5915a3f6e2b122e786e0dd800cf7195bf8/docs/data-model.md' },
      { label: 'Paseo docs: configuration', url: 'https://github.com/getpaseo/paseo/blob/2418ed5915a3f6e2b122e786e0dd800cf7195bf8/public-docs/configuration.md' },
    ],
    details: {
      use: {
        manager: 'Developers let several agents work at once and look after them from a phone.',
        developer: 'You start agents in workspaces, each with its own worktree if you want, and follow them from the desktop or a phone.',
      },
      example: {
        manager: 'Maya starts an agent for the reservation search before lunch and answers its question on her phone. In BeadSpec+ the issue stays in progress until it is closed.',
        developer: 'On `harbor-9k2.3` you choose **Open in**, then Paseo. It opens the project folder. You copy the prompt from BeadSpec+ and paste it there.',
      },
      limits: {
        manager: 'It shows issues and plans only with add-ons by other people, which we did not test.',
        developer: 'It shows issues and plans only with add-ons, which we did not test. BeadSpec+ cannot fill in a prompt there. Antigravity has two open problems with MCP tools in Paseo.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
  {
    id: 'rex',
    name: 'Rex',
    needed: false,
    summary: 'Keeps terminal sessions running, so that you can leave your coding agents and come back.',
    stores: {
      manager: 'What was on the screen of your sessions. Issues and plans stay in the project.',
      developer: 'Sessions with their history, in `~/.local/state/rex` on Linux, `~/Library/Application Support/rex` on macOS and `%LocalAppData%\\rex` on Windows. Issues and plans stay in the project.',
    },
    storesSources: [
      { label: 'Rex docs: session restore', url: 'https://www.superlogical.com/rex/docs/features/session-restore' },
    ],
    details: {
      use: {
        manager: 'Developers let agents run in it, close the app and find everything as it was, also from a phone.',
        developer: 'You run agents in its terminals. Its server keeps them, so you can close the app and come back later, also from another device.',
      },
      example: {
        manager: 'Maya leaves an agent working on the reservation search and goes home. The next day she finds it where she left it. BeadSpec+ shows what happened to the issue meanwhile.',
        developer: 'An agent works on `harbor-9k2.3` in a Rex tab. You close the app. The agent goes on, and BeadSpec+ shows the issue when its status changes.',
      },
      limits: {
        manager: 'It shows no issues or plans. Its maker keeps the program’s code closed, so we could read only its documentation.',
        developer: 'It shows no issues or plans. Its source is closed, so we could read only its docs. There is no Rex app for Linux yet, only the server and the command.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
  {
    id: 'paradev',
    name: 'Paradev',
    needed: false,
    summary: 'Runs several coding agents side by side, each in its own copy of your project. Formerly Superset.',
    stores: {
      manager: 'A list of your projects and work areas, and the copies of the project that agents work in. It needs an account. Issues and plans stay in the project.',
      developer: 'Projects and workspaces, in `host.db` below `~/.paradev/host`. The worktrees are in `~/.paradev/worktrees`. Older versions used `~/.superset`. It needs an account.',
    },
    storesSources: [
      { label: 'Paradev source: database', url: 'https://github.com/ParadevAI/Paradev/blob/030cc7a/apps/desktop/src/main/lib/host-db-workspace-name.ts' },
      { label: 'Paradev source: worktrees', url: 'https://github.com/ParadevAI/Paradev/blob/030cc7a/packages/host-service/src/trpc/router/workspace-creation/shared/worktree-paths.ts' },
    ],
    details: {
      use: {
        manager: 'Developers give each agent its own copy of the project, so that agents do not disturb each other.',
        developer: 'You start a workspace for each task. Each one is a worktree with its own terminals and agent.',
      },
      example: {
        manager: 'One agent works on the reservation search, another on the tide table import, each in its own copy. BeadSpec+ shows both issues in one list.',
        developer: 'One workspace is for `harbor-9k2.3`, another for `harbor-4fd`. An agent in a worktree still reaches the issues of the project.',
      },
      limits: {
        manager: 'It shows no issues from Beads, and BeadSpec+ cannot open it for you. There is no version for Windows yet.',
        developer: 'It shows no issues from Beads. BeadSpec+ cannot open it, because the ID of a workspace is available only from Paradev’s own command. Work that you have not committed is missing from a new workspace. There is no Windows version yet.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
  {
    id: 'orca',
    name: 'Orca',
    needed: false,
    summary: 'A free app for running several coding agents at once, each in its own copy of your project.',
    stores: {
      manager: 'A list of your projects, its settings, and the copies of the project that agents work in. Issues and plans stay in the project.',
      developer: 'Projects and settings, in `~/.config/orca` on Linux, `~/Library/Application Support/orca` on macOS and `%APPDATA%\\orca` on Windows. The worktrees are in `~/orca/workspaces`, unless you choose another place. Conversations of agents in its terminals stay in the files of each agent. Issues and plans stay in the project.',
    },
    storesSources: [
      { label: 'Orca source: profile folder', url: 'https://github.com/stablyai/orca/blob/v1.4.321/src/cli/runtime/profile/metadata.ts' },
      { label: 'Orca source: profiles', url: 'https://github.com/stablyai/orca/blob/v1.4.321/src/shared/orca-profiles/constants.ts' },
      { label: 'Orca docs: worktrees', url: 'https://orca.dev/docs/model/worktrees' },
      { label: 'Orca docs: session history', url: 'https://orca.dev/docs/agents/session-history' },
    ],
    details: {
      use: {
        manager: 'Developers give each agent its own copy of the project, so that agents do not disturb each other. They can also follow the agents from a phone.',
        developer: 'You create a worktree for each task and start an agent in it, such as Claude Code or Codex. You can follow the agents from a phone.',
      },
      example: {
        manager: 'Maya opens the issue about the tide table import in BeadSpec+ and chooses **Open in**. Orca creates a copy of the project for it. She starts an agent there and gives it the prompt from BeadSpec+.',
        developer: 'On `harbor-4fd` you choose **Open in**, then Orca. It creates the worktree `harbor-4fd`. You start an agent there and paste the prompt from BeadSpec+.',
      },
      limits: {
        manager: 'It shows issues and plans only with add-ons by other people, which we did not test. Orca can show tasks from GitHub, GitLab, Linear and Jira.',
        developer: 'It shows Beads issues and OpenSpec changes only with community plugins, which we did not test and nobody at Orca has reviewed. Its own task page has GitHub, GitLab, Linear and Jira. BeadSpec+ cannot fill in a prompt there. Work that you have not committed is missing from a new worktree.',
      },
      need: NOT_NEEDED,
      missing: MISSING,
    },
  },
]

/** `environmentAbout('herdr').summary` */
export function environmentAbout(id: EnvironmentId): EnvironmentAbout {
  const about = ENVIRONMENTS_ABOUT.find(entry => entry.id === id)
  if (!about) throw new Error(`No text about ${id}`)
  return about
}
