import type { Claim, Environment, SourceLink, Support, Basis } from './types'

/**
 * What the pages under Settings → Agent environments say. To update a statement, change it
 * here together with its links, the version of the product and this date.
 *
 * Everything was read in docs, source code, releases and issues. Nothing was tried in a
 * running copy, so do not write that something "was tested" here.
 */
export const CHECKED_ON = '2026-12-23'

const claim = (support: Support, basis: Basis, reason: string, ...sources: SourceLink[]): Claim =>
  ({ support, basis, reason, sources })
const link = (label: string, url: string): SourceLink => ({ label, url })

const T3 = 'https://github.com/pingdotgg/t3code/blob/38ca15979313b1e4369a968dd1b8f9e88276ad22'
const PASEO = 'https://github.com/getpaseo/paseo/blob/2418ed5915a3f6e2b122e786e0dd800cf7195bf8'
const PARADEV = 'https://github.com/ParadevAI/Paradev/blob/030cc7a'
const CHAMBER = 'https://github.com/openchamber/openchamber/blob/8cab505'
const OPENCODE = 'https://github.com/anomalyco/opencode/blob/v2.6.6'
const REX_DOCS = 'https://www.superlogical.com/rex/docs'

const T3_TOOLS = link('T3 Code docs: tools', `${T3}/docs/user/tools.md`)
const T3_CLAUDE = link('T3 Code docs: Claude', `${T3}/docs/user/providers-claude.md`)
const T3_PI = link('T3 Code docs: Pi', `${T3}/docs/user/providers-pi.md`)
const PASEO_DOCS = link('Paseo docs', `${PASEO}/public-docs/index.md`)
const PASEO_PI = link('Paseo source: Pi', `${PASEO}/packages/server/src/server/agent/providers/pi/agent.ts`)
const HERDR_GUIDE = link('Herdr guide', 'https://herdr.dev/guide')
const HERDR_REPO = link('Herdr source', 'https://github.com/herdrdev/herdr')
const HERDR_APP_REPO = link('Herdr desktop app source', 'https://github.com/herdrdev/herdr-app')
const HERDR_GASCITY = link('herdr-gascity', 'https://github.com/gastownhall/herdr-gascity')
const REX_CLI = link('Rex docs: command line', `${REX_DOCS}/automate/cli`)
const REX_GASCITY = link('rex-gascity', 'https://github.com/docbobo/rex-gascity')
const PARADEV_AGENTS = link('Paradev source: agents', `${PARADEV}/packages/shared/src/builtin-terminal-agents.ts`)
const PARADEV_PLUGINS = link('Paradev plugins', 'https://github.com/ParadevAI/Paradev/tree/030cc7a/plugins')
const PARADEV_BUILD = link('Paradev docs: build a plugin', `${PARADEV}/apps/docs/content/docs/plugins/build-a-plugin.mdx`)
const PARADEV_WINDOWS = link('Paradev issue 10711', 'https://github.com/ParadevAI/Paradev/issues/10711')
const CHAMBER_MCP = link('OpenChamber docs: MCP', `${CHAMBER}/packages/docs/content/docs/mcp.mdx`)
const CHAMBER_DIRECTORY = link('OpenChamber extensions', 'https://openchamber.dev/extensions/')
const OPENCODE_CLAUDE = link(
  'OpenCode source: Claude Agent',
  `${OPENCODE}/packages/core/src/plugin/provider/claude-agent/claude/query-options.ts`,
)

export const ENVIRONMENTS: readonly Environment[] = [
  {
    id: 't3code',
    name: 'T3 Code',
    summary: 'T3 Code is a free app for running coding agents such as Claude Code and Codex side by side, on your computer or phone.',
    homepage: 'https://github.com/pingdotgg/t3code',
    license: 'MIT',
    platforms: 'Windows, macOS, Linux, web, iOS and Android',
    connection: 'T3 Code runs the coding agents that you already have, with their own settings. An agent that is connected to BeadSpec can read your issues and plans in T3 Code as well.',
    agentSetup: 'One setup in the agent is enough. T3 Code keeps the agent’s own MCP servers and skills.',
    agentExceptions: [
      'If you gave T3 Code a separate Claude or Codex settings folder, set up the agent for that folder too.',
      'T3 Code reaches OpenCode by a server address. The settings of that server count, wherever it runs.',
      'Antigravity: T3 Code does not look for skills in ~/.agents/skills, unless that folder is listed in ~/.gemini/config/skills.json. ~/.gemini/config/skills works.',
      'Pi needs version 0.99.0 or newer. The server list in T3 Code does not reach Pi, so set it up in Pi itself.',
    ],
    goodToKnow: [
      'T3 Code shows no issues or plans itself. Keep BeadSpec open next to it.',
      'Threads that are already open do not notice a new setup. Start a new one.',
    ],
    open: 'Opens T3 Code with a draft that names the issue. Nothing is sent until you send it. The link (t3code://) stays on this computer. It is in T3 Code’s source, but not in its user docs, so an update could change it.',
    products: [{
      app: 't3code',
      name: 'T3 Code',
      version: '0.1.17',
      setup: [
        { text: 'Install T3 Code from its download page.' },
        { text: 'Connect BeadSpec to each coding agent that you use: in BeadSpec, under Settings → Coding agents.' },
        { text: 'Start a new thread in T3 Code and ask: “Which BeadSpec project is this?”' },
        {
          text: 'Instead of step 2 you can add the server once in T3 Code, under Settings → Tools. It then reaches all agents except Pi. Do one or the other, not both.',
          commands: [{ where: 'Name', text: 'beadspec' }, { where: 'Command', text: '{beadspec-mcp}' }],
        },
      ],
      support: {
        beads: claim('limits', 'conclusion', 'Agents can run bd and use BeadSpec’s tools. T3 Code has no view of your issues.', T3_TOOLS, T3_CLAUDE),
        openspec: claim('limits', 'conclusion', 'Agents can run openspec and use its skills. T3 Code has no view of your plans.', T3_TOOLS, T3_CLAUDE),
        gitnexus: claim('limits', 'conclusion', 'Works through the setup of each agent. We saw no automatic GitNexus setup for Pi.', T3_TOOLS,
          link('GitNexus source: setup', 'https://github.com/abhigyanpatwari/GitNexus/blob/HEAD/gitnexus/src/cli/editor-targets.ts')),
        gascity_runs: claim('no', 'conclusion', 'Gas City has a connection named t3bridge, but it calls functions that the normal T3 Code does not have.',
          link('Gas City: t3bridge', 'https://github.com/gastownhall/gascity/tree/main/internal/runtime/t3bridge')),
        gascity_shown: claim('no', 'source', 'T3 Code shows no Gas City agents. An agent in T3 Code can still run gc.', link('T3 Code source', 'https://github.com/pingdotgg/t3code')),
        mcp: claim('limits', 'docs', 'Set it up in each agent, or once in T3 Code for all agents except Pi.', T3_TOOLS, T3_PI),
        wsl: claim('limits', 'source', 'T3 Code can work inside WSL. Its command cannot open a WSL folder in the Windows app, so BeadSpec offers only the draft.',
          link('T3 Code issue 62875', 'https://github.com/pingdotgg/t3code/issues/62875')),
      },
      addOns: [],
    }],
  },
  {
    id: 'paseo',
    name: 'Paseo',
    summary: 'Paseo is a free app for running several coding agents at once and following them from your computer or phone.',
    homepage: 'https://github.com/getpaseo/paseo',
    license: 'Apache-2.0, except for marked parts',
    platforms: 'Windows, macOS, Linux, iOS and Android',
    connection: 'Paseo runs the coding agents that you already have, with their own settings. An agent that is connected to BeadSpec can read your issues and plans in Paseo as well.',
    agentSetup: 'One setup in the agent is enough. Paseo keeps the agent’s own MCP servers and skills, and has no list of servers of its own.',
    agentExceptions: [
      'If you gave Paseo a separate Codex settings folder, set up the agent for that folder too.',
      'Antigravity may not see BeadSpec in its first answer (Paseo issue 11932). Ask again.',
      'Antigravity may not see BeadSpec at all if you switched off Paseo’s own tools (Paseo issue 14068).',
      'Pi needs version 0.99.0 or newer.',
    ],
    goodToKnow: [
      'Agents that are already running do not notice a new setup. Start a new one.',
      'Paseo’s plugins can do everything that your user account can do. Install only what you trust.',
    ],
    open: 'Opens the project folder in Paseo’s desktop app. Paseo has no way to fill in a prompt, so copy it here and paste it there.',
    products: [{
      app: 'paseo',
      name: 'Paseo',
      version: '0.22.4',
      setup: [
        { text: 'Install Paseo from its download page.' },
        { text: 'Connect BeadSpec to each coding agent that you use: in BeadSpec, under Settings → Coding agents.' },
        { text: 'Start a new agent in Paseo and ask: “Which BeadSpec project is this?”' },
      ],
      support: {
        beads: claim('works', 'source', 'Agents can run bd and use BeadSpec’s tools. The add-on paseo-beads shows issues inside Paseo.', PASEO_DOCS,
          link('paseo-beads', 'https://github.com/omercnet/paseo-plugins')),
        openspec: claim('limits', 'conclusion', 'Agents can run openspec and use its skills. To see plans inside Paseo you need an add-on.', PASEO_DOCS,
          link('openspec-viewer', 'https://github.com/framatsch/paseo-openspec')),
        gitnexus: claim('limits', 'conclusion', 'Works through the setup of each agent. We saw no automatic GitNexus setup for Pi.', PASEO_DOCS,
          link('GitNexus source: setup', 'https://github.com/abhigyanpatwari/GitNexus/blob/HEAD/gitnexus/src/cli/editor-targets.ts')),
        gascity_runs: claim('no', 'source', 'We found no way to run Gas City’s agents in Paseo. They do not become Paseo chats.',
          link('paseo-gas-city', 'https://github.com/omercnet/paseo-plugins')),
        gascity_shown: claim('limits', 'source', 'The add-on paseo-gas-city shows cities and agents. It was written for Gas City 1.4.1; newer versions are not checked.',
          link('paseo-gas-city', 'https://github.com/omercnet/paseo-plugins')),
        mcp: claim('limits', 'source', 'Set it up in each agent. Antigravity has two open bugs, and Pi needs version 0.99.0 or newer.', PASEO_DOCS, PASEO_PI,
          link('Paseo issue 14068', 'https://github.com/getpaseo/paseo/issues/14068'),
          link('Paseo issue 11932', 'https://github.com/getpaseo/paseo/issues/11932')),
        wsl: claim('unchecked', 'docs', 'Paseo’s public docs do not mention WSL.', PASEO_DOCS),
      },
      addOns: [
        {
          name: 'paseo-beads', author: 'omercnet', url: 'https://github.com/omercnet/paseo-plugins', license: 'MIT', lastActivity: '2026-12-23',
          what: 'Shows ready, running and blocked issues, and puts the next one into a draft.', writes: 'No, it only reads',
        },
        {
          name: 'paseo-gas-city', author: 'omercnet', url: 'https://github.com/omercnet/paseo-plugins', license: 'MIT', lastActivity: '2026-12-11',
          what: 'Shows cities, agents, convoys and events of Gas City.', writes: 'Only if you switch its actions on; it asks each time',
        },
        {
          name: 'openspec-viewer', author: 'framatsch', url: 'https://github.com/framatsch/paseo-openspec', license: 'AGPL-3.0-or-later', lastActivity: '2026-12-19',
          what: 'Shows OpenSpec changes and specs.', writes: 'No, but its optional buttons start agents',
        },
        {
          name: 'paseo-beads-board', author: 'jmkelly', url: 'https://github.com/jmkelly/paseo-beads-board', license: 'MIT', lastActivity: '2026-09-28',
          what: 'A board of issues. Quiet since September.', writes: 'Yes: creates, closes and comments on issues',
        },
        {
          name: 'paseo-tasks', author: 'kevguy', url: 'https://github.com/kevguy/paseo-tasks', license: 'MIT', lastActivity: '2026-12-05',
          what: 'A list of issues, read through a Beads wrapper that you set up.', writes: 'No, it only reads',
        },
        {
          name: 'paseo-openspec-orchestrator', author: 'seniorkonung', url: 'https://github.com/seniorkonung/paseo-openspec-orchestrator', license: null, lastActivity: '2026-10-29',
          what: 'Runs agents along OpenSpec changes.', writes: 'Not checked',
        },
      ],
    }],
  },
  {
    id: 'herdr',
    name: 'Herdr',
    summary: 'Herdr keeps your coding agents running in terminals and shows which ones are working or waiting for you.',
    homepage: 'https://herdr.dev',
    license: 'Apache-2.0',
    platforms: 'Windows, macOS and Linux',
    connection: 'Your agents run in Herdr’s terminals as they do in any other terminal. They reach BeadSpec through its MCP server, which you set up in each agent. Herdr itself is not connected to BeadSpec.',
    agentSetup: 'One setup in the agent is enough, on the computer where the agent runs.',
    agentExceptions: [
      'The Windows desktop app can run agents inside WSL. Set those up inside WSL.',
      'Herdr loads no MCP servers itself.',
    ],
    goodToKnow: [
      'The terminal program and the desktop app are separate programs. They do not share agents, and add-ons for one do not work in the other.',
      '“Idle” in Herdr does not mean that the work is finished.',
      'Do not start Gas City (gc) from a terminal in the desktop app: when that terminal closes, Herdr ends everything that was started from it.',
    ],
    open: 'Opens the project folder as a new workspace or space. Herdr must be open. Each click makes another one, even if the project is already open there.',
    products: [
      {
        app: 'herdr_terminal',
        name: 'Herdr in the terminal',
        version: '0.9.5',
        setup: [
          {
            text: 'Install it. These commands download and run the makers’ installer.',
            commands: [
              { where: 'Linux, WSL and macOS', text: 'curl -fsSL https://herdr.dev/install.sh | sh' },
              { where: 'macOS with Homebrew', text: 'brew install herdr' },
              { where: 'Windows PowerShell', text: 'irm https://herdr.dev/install.ps1 | iex' },
            ],
          },
          { text: 'Connect BeadSpec to each coding agent that you use: in BeadSpec, under Settings → Coding agents.' },
          { text: 'Start Herdr in your project folder, start an agent in it, and ask: “Which BeadSpec project is this?”', commands: [{ where: 'Terminal', text: 'herdr' }] },
        ],
        support: {
          beads: claim('limits', 'conclusion', 'Agents can run bd in Herdr. To see issues in Herdr you need an add-on.', HERDR_REPO,
            link('herdr-beads', 'https://github.com/miiraheart/herdr-beads')),
          openspec: claim('limits', 'conclusion', 'Agents can run openspec in Herdr. To see plans in Herdr you need an add-on.', HERDR_REPO,
            link('herdr-openspec', 'https://github.com/optioni/herdr-openspec')),
          gitnexus: claim('limits', 'conclusion', 'Works only through the setup of each agent. Herdr and GitNexus do not know each other.', HERDR_REPO),
          gascity_runs: claim('limits', 'docs', 'Only for test cities, with a Gas City built from its newest source. With Gas City 1.5.3, keep tmux.',
            link('Gas City docs: Herdr', 'https://docs.gascity.com/reference/herdr-provider'),
            link('Gas City issue 8934', 'https://github.com/gastownhall/gascity/issues/8934'),
            link('Gas City pull request 8478', 'https://github.com/gastownhall/gascity/pull/8478')),
          gascity_shown: claim('no', 'source', 'The Gas City add-on is made for the desktop app, not for the terminal program.', HERDR_GASCITY),
          mcp: claim('limits', 'conclusion', 'Set it up in each agent. Herdr itself loads no MCP servers.', HERDR_REPO),
          wsl: claim('unchecked', 'conclusion', 'It should run inside WSL like any Linux program, but we found no page about it.', HERDR_GUIDE),
        },
        addOns: [
          {
            name: 'herdr-beads', author: 'miiraheart', url: 'https://github.com/miiraheart/herdr-beads', license: 'MIT', lastActivity: '2026-10-08',
            what: 'List, table and board of your issues. Linux and macOS.', writes: 'Yes: claims, creates, changes and closes issues',
          },
          {
            name: 'beady-eye', author: 'CodeForBreakfast', url: 'https://github.com/CodeForBreakfast/beady-eye', license: 'Apache-2.0', lastActivity: '2026-12-23',
            what: 'Shows your issues.', writes: 'No, it only reads',
          },
          {
            name: 'herdr-beads', author: 'hexsprite', url: 'https://github.com/hexsprite/herdr-beads', license: 'MIT', lastActivity: '2026-09',
            what: 'Shows details of an issue when you click its ID.', writes: 'Not checked',
          },
          {
            name: 'btui', author: 'AndreasDellrud', url: 'https://github.com/AndreasDellrud/beads-tui', license: 'MIT', lastActivity: '2026-12-14',
            what: 'A terminal program for Beads that can open worktrees in Herdr.', writes: 'Not checked',
          },
          {
            name: 'herdr-openspec', author: 'optioni', url: 'https://github.com/optioni/herdr-openspec', license: 'MIT', lastActivity: '2026-11-01',
            what: 'Shows OpenSpec changes. Linux and macOS.', writes: 'No, it only reads',
          },
          {
            name: 'herdr-openspec', author: 'FlorisKr', url: 'https://github.com/FlorisKr/herdr-openspec', license: 'MIT', lastActivity: '2026-10-07',
            what: 'Shows OpenSpec changes.', writes: 'Only by opening your editor',
          },
          {
            name: 'spec-kanban', author: 'Zeotyn', url: 'https://github.com/Zeotyn/spec-kanban', license: 'MIT', lastActivity: '2026-12-02',
            what: 'A board of OpenSpec changes that can start agents on them.', writes: 'Starts agents; the rest is not checked',
          },
          {
            name: 'herdr-beads', author: 'rodrigosetti', url: 'https://github.com/rodrigosetti/herdr-beads', license: null, lastActivity: '2026-11',
            what: 'Gives issues to agents in the background. macOS and one agent only.', writes: 'Starts agents; the rest is not checked',
          },
        ],
      },
      {
        app: 'herdr_desktop',
        name: 'Herdr desktop app',
        version: '0.1.21',
        setup: [
          {
            text: 'Install it. These commands download and run the makers’ installer, which also installs herdr-core.',
            commands: [
              { where: 'macOS with Homebrew', text: 'brew install --cask herdr-app' },
              { where: 'Windows PowerShell', text: 'irm https://releases.herdr.dev/app/install.ps1 | iex' },
              { where: 'Linux', text: 'curl -fsSL https://releases.herdr.dev/app/install.sh | sh' },
            ],
          },
          { text: 'If your projects are inside WSL, open Settings → Machines in Herdr and choose your distribution.' },
          { text: 'Connect BeadSpec to each coding agent that you use: in BeadSpec, under Settings → Coding agents.' },
          { text: 'Start an agent in Herdr and ask: “Which BeadSpec project is this?”' },
        ],
        support: {
          beads: claim('limits', 'conclusion', 'Agents can run bd in Herdr. To see issues in Herdr you need an add-on.', HERDR_APP_REPO,
            link('herdr-beads-dashboard', 'https://github.com/janlink/herdr-beads-dashboard')),
          openspec: claim('limits', 'conclusion', 'Agents can run openspec in Herdr. The add-on that shows plans also changes them.', HERDR_APP_REPO,
            link('herdr-openspec by AshMcConnell', 'https://github.com/AshMcConnell/herdr-openspec')),
          gitnexus: claim('limits', 'conclusion', 'Works only through the setup of each agent. Herdr and GitNexus do not know each other.', HERDR_APP_REPO),
          gascity_runs: claim('no', 'docs', 'Not with a released Gas City: the connection (runtime-herdr-core) needs a newer one, and starts no agents on macOS.',
            link('Gas City packs', 'https://github.com/gastownhall/gascity-packs'),
            link('Gas City packs issue 680', 'https://github.com/gastownhall/gascity-packs/issues/680')),
          gascity_shown: claim('no', 'source', 'Not yet. The add-on herdr-gascity has no release and needs a newer Gas City than 1.5.3.', HERDR_GASCITY,
            link('herdr-gascity issue 27', 'https://github.com/gastownhall/herdr-gascity/issues/27')),
          mcp: claim('limits', 'conclusion', 'Set it up in each agent. Herdr itself loads no MCP servers.', HERDR_APP_REPO),
          wsl: claim('works', 'docs', 'Since version 0.1.19 the Windows app can run terminals and agents inside a WSL distribution.', HERDR_GUIDE, HERDR_APP_REPO),
        },
        addOns: [
          {
            name: 'herdr-gascity', author: 'gastownhall (Gas City)', url: 'https://github.com/gastownhall/herdr-gascity', license: 'MIT', lastActivity: '2026-11-18',
            what: 'Shows agents of Gas City, answers them and has a work board. Does not work with Gas City 1.5.3.', writes: 'Yes: creates, gives out, closes and reopens issues',
          },
          {
            name: 'herdr-beads-dashboard', author: 'janlink', url: 'https://github.com/janlink/herdr-beads-dashboard', license: 'MIT', lastActivity: '2026-11-12',
            what: 'A tree of your issues. Needs bd on each computer, so on Windows and in WSL.', writes: 'Yes: starts, closes and reopens issues',
          },
          {
            name: 'herdr-openspec', author: 'AshMcConnell', url: 'https://github.com/AshMcConnell/herdr-openspec', license: 'MIT', lastActivity: '2026-12-01',
            what: 'Shows OpenSpec changes.', writes: 'Yes: ticks tasks and archives changes',
          },
          {
            name: 'herdr-beads-mod', author: 'gcaton', url: 'https://github.com/gcaton/herdr-beads-mod', license: null, lastActivity: '2026-12-23',
            what: 'Shows issues and sends one to an agent.', writes: 'Reads issues only, but starts work in an agent',
          },
        ],
      },
    ],
  },
  {
    id: 'rex',
    name: 'Rex',
    summary: 'Rex, made by Superlogical, keeps terminal sessions running, so that you can leave your coding agents and come back to them.',
    homepage: 'https://www.superlogical.com/rex',
    closedSource: true,
    license: 'Closed source, with its own terms. BeadSpec only links to it',
    platforms: 'macOS and iOS. Server and command also on Linux and Windows; the Windows app is an early version by invitation',
    connection: 'Your agents run in Rex’s terminals as they do in any other terminal. They reach BeadSpec through its MCP server, which you set up in each agent. Rex itself is not connected to BeadSpec.',
    agentSetup: 'One setup in the agent is enough, on the computer where the Rex server and the agent run.',
    agentExceptions: ['Rex loads no MCP servers itself.'],
    goodToKnow: [
      'Other programs are called rex too. BeadSpec tells you if it finds one that it does not recognise.',
      'Rex commands start its server on their own. BeadSpec switches that off when it looks for Rex.',
      '“Idle” in Rex does not mean that the work is finished.',
    ],
    open: 'Opens the project folder as a new tab in the Rex app, on macOS and Windows. There is no Rex app for Linux yet.',
    products: [{
      app: 'rex',
      name: 'Rex',
      version: '1.0.1',
      setup: [
        { text: 'Install Rex from its website, and read its terms there.' },
        { text: 'Connect BeadSpec to each coding agent that you use: in BeadSpec, under Settings → Coding agents.' },
        { text: 'Start an agent in Rex and ask: “Which BeadSpec project is this?”' },
        {
          text: 'Optional: let your agents control Rex. This also adds hooks to the agent’s settings. The first command only shows what would change.',
          commands: [
            { where: 'Show', text: 'rex skill setup --agent claude --dry-run' },
            { where: 'Do it', text: 'rex skill setup --agent claude' },
          ],
        },
      ],
      support: {
        beads: claim('limits', 'conclusion', 'Agents can run bd in Rex. We found no view of issues for Rex.', REX_CLI),
        openspec: claim('limits', 'conclusion', 'Agents can run openspec in Rex. We found no view of plans for Rex.', REX_CLI),
        gitnexus: claim('limits', 'conclusion', 'Works only through the setup of each agent. Rex and GitNexus do not know each other.', REX_CLI),
        gascity_runs: claim('limits', 'source', 'Possible on macOS and Linux with the add-on rex-gascity. We saw no test of it with Rex 1.x or Gas City 1.5.3, so tmux stays the safer choice.', REX_GASCITY),
        gascity_shown: claim('limits', 'source', 'Only with an optional part of the add-on rex-gascity. It changes your Rex settings file, and we did not check what it can control.', REX_GASCITY),
        mcp: claim('limits', 'conclusion', 'Set it up in each agent. Rex itself loads no MCP servers.', REX_CLI),
        wsl: claim('unchecked', 'conclusion', 'The server and command should run inside WSL, but we found no page about setting that up.',
          link('Rex changelog', 'https://www.superlogical.com/rex/changelog')),
      },
      addOns: [
        {
          name: 'rex-gascity', author: 'docbobo', url: 'https://github.com/docbobo/rex-gascity', license: 'MIT', lastActivity: '2026-12-19',
          what: 'Runs the agents of Gas City in Rex: a session per city, a tab per project. macOS and Linux.', writes: 'Yes: Gas City’s settings, and Rex’s settings for the view',
        },
        {
          name: 'gc-runtime-rex', author: 'Toady00', url: 'https://github.com/Toady00/gc-runtime-rex', license: 'MIT', lastActivity: '2026-12-13',
          what: 'The same idea, macOS only. Needs a Gas City change that is not released.', writes: 'Not checked',
        },
        {
          name: 'rex-config', author: 'johnstegeman', url: 'https://github.com/johnstegeman/rex-config', license: null, lastActivity: '2026-12-04',
          what: 'One person’s setup that turns an issue into a branch and an agent.', writes: 'Yes: claims issues',
        },
      ],
    }],
  },
  {
    id: 'paradev',
    name: 'Paradev',
    summary: 'Paradev, formerly Superset, runs several coding agents side by side, each in its own copy of your project.',
    homepage: 'https://github.com/ParadevAI/Paradev',
    license: 'MIT',
    platforms: 'macOS. Linux is experimental, and there is no Windows version yet',
    connection: 'Paradev starts the coding agent that you already have, in a separate worktree for each task. The agent brings its connection to BeadSpec with it. Nothing is installed in Paradev.',
    agentSetup: 'One setup in the agent is enough. BeadSpec finds the project from the worktree.',
    agentExceptions: [
      'With several Claude or Codex accounts, set up the default one. Paradev copies its servers and skills to the others.',
      'Paradev’s plugins cannot bring BeadSpec along: they take only servers on the public internet.',
    ],
    goodToKnow: [
      'Paradev starts agents without asking you to approve each action. To let them read but not change issues through BeadSpec, add --read-only to its MCP server. That does not limit bd itself.',
      'Work that you have not committed is missing from a new workspace, OpenSpec changes included.',
      'Paradev needs an account, and its cloud workspaces cannot reach BeadSpec on this computer.',
      '“Idle” in Paradev does not mean that the work succeeded.',
      'BeadSpec does not run Paradev’s command, because it can rename the older ~/.superset folder. So it cannot always tell the version.',
    ],
    open: 'Not offered. Paradev opens a workspace by its own ID, and only its command knows that ID. You can copy the prompt.',
    products: [{
      app: 'paradev',
      name: 'Paradev',
      version: '2.0.23',
      setup: [
        { text: 'Install Paradev from its download page and sign in.' },
        { text: 'Connect BeadSpec to each coding agent that you use: in BeadSpec, under Settings → Coding agents.' },
        { text: 'Add your project in Paradev and start a new agent in a terminal there. Restart agents that are already running.' },
        { text: 'Ask the agent: “Which BeadSpec project is this?”' },
      ],
      support: {
        beads: claim('limits', 'conclusion', 'Agents can run bd in their worktree. Paradev shows no issues from Beads.', PARADEV_AGENTS, PARADEV_PLUGINS),
        openspec: claim('limits', 'conclusion', 'Works in terminals. A user once reported that OpenSpec’s skills did not run in its chat; we did not check that again.', PARADEV_AGENTS,
          link('OpenSpec discussion 924', 'https://github.com/Fission-AI/OpenSpec/issues/924')),
        gitnexus: claim('limits', 'conclusion', 'Works through the setup of each agent. A new worktree may have no index of its own yet.', PARADEV_AGENTS,
          link('GitNexus pull request 3954', 'https://github.com/abhigyanpatwari/GitNexus/pull/3954')),
        gascity_runs: claim('no', 'source', 'We found no way to run Gas City’s agents in Paradev.', PARADEV_PLUGINS),
        gascity_shown: claim('no', 'source', 'Paradev shows no Gas City agents. You can still type gc in one of its terminals.', PARADEV_PLUGINS),
        mcp: claim('limits', 'conclusion', 'Set it up in each agent, not as a Paradev plugin. It cannot be reached from cloud workspaces.', PARADEV_AGENTS, PARADEV_BUILD),
        wsl: claim('no', 'docs', 'There is no Windows version. The Linux command inside WSL is not documented.', PARADEV_WINDOWS),
      },
      addOns: [],
    }],
  },
  {
    id: 'openchamber',
    name: 'OpenChamber',
    summary: 'OpenChamber is a desktop and web app for working with coding agents. It is built on OpenCode and can also use Claude.',
    homepage: 'https://github.com/openchamber/openchamber',
    license: 'MIT',
    platforms: 'Windows, macOS, Linux, web, VS Code, iOS and Android',
    connection: 'OpenChamber reads the settings of OpenCode. When BeadSpec is connected to OpenCode, the agents in OpenChamber can use your issues and plans.',
    agentSetup: 'Set up OpenCode, even if you use Claude in OpenChamber. OpenChamber also reads skills from ~/.claude/skills and ~/.agents/skills.',
    agentExceptions: [
      'Claude in OpenChamber ignores the MCP servers and hooks of your Claude Code. The setup in OpenCode covers it.',
      'The hook that GitNexus installs for OpenCode does not run here, so agents must ask GitNexus themselves.',
      'Antigravity works only through an add-on, and we did not check it with BeadSpec.',
    ],
    goodToKnow: [
      'A chat outside a project belongs to no BeadSpec project. The agent must choose one first.',
      'The board for OpenSpec notices changes from BeadSpec only after you choose Refresh there.',
      'The VS Code version does not support add-ons.',
      '“Idle” in OpenChamber does not say whether the work succeeded.',
    ],
    open: 'Offered for an issue whose assignee is an OpenCode session (opencode:ses_…): opens that session. OpenChamber’s desktop app has no link that opens a project or a new session, so copy the prompt instead.',
    products: [{
      app: 'openchamber',
      name: 'OpenChamber',
      version: '2.11.2',
      setup: [
        { text: 'Install OpenChamber from its download page and open your project in it.' },
        { text: 'Connect BeadSpec to OpenCode: in BeadSpec, under Settings → Coding agents. Or add this entry to OpenCode’s settings yourself:', commands: [
          { where: '~/.config/opencode/opencode.json', text: '{ "mcp": { "beadspec": { "type": "local", "command": ["{beadspec-mcp}"], "enabled": true } } }' },
        ] },
        { text: 'In OpenChamber, open Settings → MCP and look for beadspec.' },
        { text: 'Start a session in your project and ask: “Which BeadSpec project is this?”' },
        {
          text: 'Optional: tell agents about Beads and GitNexus. The first command adds a section to AGENTS.md in your project, the second changes the settings of your agents.',
          commands: [{ where: 'In the project folder', text: 'bd setup opencode' }, { where: 'Anywhere', text: 'gitnexus setup' }],
        },
      ],
      support: {
        beads: claim('limits', 'source', 'Agents can use bd, for example after bd setup opencode. To see issues in OpenChamber you need a young add-on.',
          link('Beads docs: OpenCode', 'https://github.com/gastownhall/beads/blob/main/docs/integrations/opencode.md'),
          link('Beads add-on', 'https://github.com/andrzejchm/appflate-openchamber-extensions/tree/390c6fd/packages/beads')),
        openspec: claim('limits', 'source', 'Files, commands and skills work, and an add-on shows a board. The board is missing in VS Code.',
          link('openchamber-openspec', 'https://github.com/jaythomasonprojects/openchamber-openspec')),
        gitnexus: claim('limits', 'source', 'Its tools and skills work. Its automatic hook does not run, because it is written for OpenCode 1.',
          link('GitNexus source: hook', 'https://github.com/abhigyanpatwari/GitNexus/blob/HEAD/gitnexus/hooks/opencode/gitnexus-plugin.js'),
          link('OpenCode docs: old plugins', `${OPENCODE}/services/site/src/docs/content/build/plugins/migrate-v1.mdx`)),
        gascity_runs: claim('no', 'source', 'We found no way to run Gas City’s agents in OpenChamber.', CHAMBER_DIRECTORY),
        gascity_shown: claim('no', 'source', 'OpenChamber shows no Gas City agents, and its directory has no add-on for that.', CHAMBER_DIRECTORY),
        mcp: claim('limits', 'conclusion', 'Set it up in OpenCode. A setup in Claude Code alone does not reach OpenChamber.', CHAMBER_MCP, OPENCODE_CLAUDE),
        wsl: claim('limits', 'docs', 'The Windows app does not start an OpenCode inside WSL. The VS Code version supports WSL.',
          link('OpenChamber changelog', `${CHAMBER}/CHANGELOG.md`), link('OpenChamber docs: install', `${CHAMBER}/packages/docs/content/docs/install.mdx`)),
      },
      addOns: [
        {
          name: 'openchamber-openspec', author: 'jaythomasonprojects', url: 'https://github.com/jaythomasonprojects/openchamber-openspec', license: 'MIT', lastActivity: '2026-12-15',
          what: 'A board of OpenSpec changes that can start work in a worktree. Needs OpenSpec 2.0 or newer.', writes: 'Yes: goal and labels of a change, and it starts agents',
        },
        {
          name: 'Beads (appflate extensions)', author: 'andrzejchm', url: 'https://github.com/andrzejchm/appflate-openchamber-extensions/tree/390c6fd/packages/beads', license: 'MIT', lastActivity: '2026-12-03',
          what: 'A board of issues that can hand one to an agent. New, by one author.', writes: 'Comments and the link to a session',
        },
        {
          name: 'opencode-beads', author: 'joshuadavidthomas', url: 'https://github.com/joshuadavidthomas/opencode-beads', license: 'MIT', lastActivity: '2026-11-14',
          what: 'Tells OpenCode’s agents about Beads and adds commands. Use it instead of bd setup opencode, not with it.', writes: 'Agents can change issues with it',
        },
        {
          name: 'opencode-beads', author: 'snarkipus', url: 'https://github.com/snarkipus/opencode-beads', license: 'MIT', lastActivity: '2026-12-22',
          what: 'Gives OpenCode’s agents actions for Beads. Use it instead of bd setup opencode, not with it.', writes: 'Agents can change issues with it',
        },
        {
          name: 'openchamber-extension-antigravity', author: 'JoseGalRe', url: 'https://github.com/JoseGalRe/openchamber-extension-antigravity', license: 'MIT', lastActivity: '2026-12-18',
          what: 'Adds Antigravity as an agent in OpenChamber.', writes: 'Not checked',
        },
      ],
    }],
  },
]
