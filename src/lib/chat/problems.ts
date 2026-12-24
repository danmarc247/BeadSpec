import type { ChatBlocker, ChatProblem, CityChat } from '../../bindings'
import type { Wording } from '../help'

/** What the user can do about a problem from here. */
export type Repair = 'tokens' | 'set-up' | 'restart' | 'look' | null

export interface Explained {
  title: string
  text: Wording
  repair: Repair
  /** The official page with the way out. */
  link?: { label: string; url: string }
}

const GO = { label: 'Install Go', url: 'https://go.dev/doc/install' }

const PROBLEMS: Record<ChatProblem, Explained> = {
  no_go: {
    title: 'Go is missing',
    text: 'The Slack service is built on the computer of the city and needs the Go programming language for that. Install it there and restart the service.',
    repair: 'restart',
    link: GO,
  },
  old_go: {
    title: 'Go is too old',
    text: 'The installed version of Go cannot build the Slack service, and it is set not to download a newer one. Update Go and restart the service.',
    repair: 'restart',
    link: GO,
  },
  build_failed: {
    title: 'The Slack service could not be built',
    text: {
      manager: 'A developer can read the reason in the log of the service.',
      developer: 'The output of the compiler is in `.gc/services/slack-channel/logs/service.log` in the city. A missing connection to the internet is a common cause.',
    },
    repair: 'restart',
    link: GO,
  },
  values_missing: {
    title: 'Gas City lost the values for Slack',
    text: {
      manager: 'This happens when the city is started from a terminal. The tokens are still stored. Hand them over again.',
      developer: '`gc start` writes the background service again from the shell it runs in. The tokens are still stored. Hand them over again, and add the line below to your shell profile.',
    },
    repair: 'set-up',
  },
  wrong_app_token: {
    title: 'The app-level token is of another kind',
    text: 'It has to start with xapp-. Slack creates it under Basic Information, App-Level Tokens.',
    repair: 'tokens',
  },
  app_token_refused: {
    title: 'Slack refused the app-level token',
    text: 'It was deleted, or it has no permission connections:write. Create a new one under Basic Information, App-Level Tokens.',
    repair: 'tokens',
  },
  no_connection: {
    title: 'Slack cannot be reached',
    text: 'The computer of the city has no connection to slack.com. The service tries again automatically.',
    repair: 'look',
  },
  wrong_workspace: {
    title: 'The workspace ID is wrong',
    text: 'Messages arrive from another workspace than the stored one, so they are dropped. Correct the workspace ID.',
    repair: 'tokens',
  },
  city_not_ready: {
    title: 'The city is still starting',
    text: 'The Slack service waits for the city and tries again automatically.',
    repair: 'look',
  },
  delivery_failed: {
    title: 'A message did not reach the agent',
    text: 'Slack delivered the message, but Gas City did not accept it. Check that the city and the agent are running.',
    repair: 'restart',
  },
  service_stopped: {
    title: 'The Slack service stopped',
    text: {
      manager: 'Restart it. If it stops again, a developer can read the reason in its log.',
      developer: 'Restart it. The reason is in `.gc/services/slack-channel/logs/service.log` in the city.',
    },
    repair: 'restart',
  },
  no_route: {
    title: 'No agent receives the messages',
    text: {
      manager: 'Slack is connected, but the city has no default agent for its messages.',
      developer: 'city.toml has no `[[extmsg.default_route]]` for slack. Gas City drops messages that have no route.',
    },
    repair: 'set-up',
  },
  wrong_name: {
    title: 'Agents cannot answer',
    text: {
      manager: 'The Slack pack was added to the city under another name than Gas City expects. A developer has to add it again.',
      developer: 'Gas City tells agents to answer with `gc slack reply-current`, so the import has to be called `slack`. Remove Slack here and set it up again.',
    },
    repair: null,
  },
}

export function explainProblem(problem: ChatProblem): Explained {
  return PROBLEMS[problem]
}

const BLOCKERS: Record<ChatBlocker, { title: string; text: Wording }> = {
  windows: {
    title: 'This city is on Windows',
    text: 'The Slack service of Gas City runs on Linux, on macOS and in WSL. Use a city that is in WSL.',
  },
  no_city: { title: 'There is no city in this folder', text: 'The file city.toml is missing. The city was moved or deleted.' },
  no_gas_city: {
    title: 'Gas City was not found',
    text: 'The program gc is not installed on the computer of the city, or it is not on the search path there.',
  },
  bad_config: {
    title: 'The settings of the city cannot be read',
    text: {
      manager: 'Gas City reports an error in the settings of this city. A developer has to correct it first.',
      developer: '`gc config show` fails for this city. Run it in a terminal to see the reason.',
    },
  },
  no_service_manager: {
    title: 'There is no service manager for your user',
    text: 'The background service of Gas City needs systemd on Linux and launchd on macOS. In WSL, systemd is switched on in /etc/wsl.conf.',
  },
  no_service: {
    title: 'Start the city once',
    text: 'The first start creates the background service of Gas City. The tokens for Slack are handed to that service.',
  },
  no_agents: {
    title: 'The city has no named agent',
    text: {
      manager: 'Messages from a chat can only go to an agent with a fixed name. A developer has to add one to the city.',
      developer: 'Gas City delivers chat messages only to a `[[named_session]]`. Add one to pack.toml.',
    },
  },
}

export function explainBlocker(blocker: ChatBlocker) {
  return BLOCKERS[blocker]
}

export const TOOL_LINKS: Record<string, { name: string; why: string; url: string }> = {
  go: { name: 'Go', why: 'builds the Slack service on this computer', url: 'https://go.dev/doc/install' },
  jq: { name: 'jq', why: 'is used by the commands with which agents answer', url: 'https://jqlang.org/download/' },
  curl: { name: 'curl', why: 'is used by the commands with which agents answer', url: 'https://curl.se/download.html' },
  git: { name: 'Git', why: 'downloads the pack', url: 'https://git-scm.com/downloads' },
}

/** Keeps the values when the city is started from a terminal. Only names, no values. */
export const PROFILE_LINE = 'export GC_SUPERVISOR_ENV="SLACK_BOT_TOKEN,SLACK_APP_TOKEN,SLACK_WORKSPACE_ID,SLACK_CHANNEL_INBOUND_TARGET,GC_CITY_NAME,GC_API_BASE_URL"'

export type SetupPart = 'tokens' | 'install' | 'connected' | 'channel'

/** What is done, in the order of the setup. */
export function finishedParts({ slack }: CityChat): Record<SetupPart, boolean> {
  const { bot_token, app_token, workspace, applied } = slack.values
  const tokens = bot_token && app_token && workspace !== null
  return {
    tokens,
    install: tokens && applied && slack.pack !== null && slack.default_agent !== null,
    connected: slack.connected,
    channel: slack.channels.length > 0,
  }
}
