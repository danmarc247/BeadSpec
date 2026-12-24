import type { ChatAction_Deserialize, ChatPack, ChatPlan, CityChat } from '../bindings'
import { CHAT_SETTINGS_KEY } from '../lib/chat/useCases'
import { hoursAgo } from './data'
import { applyDiscord, discordPlan, sampleDiscord } from './discord'
import { applyGitHub, gitHubPlan, sampleGitHub } from './github'
import { CITY_NAME, CITY_PATH } from './gascity'
import { fail, type CommandHandlers } from './ipc'
import type { DemoOptions } from './options'

// Chat in the invented city. Nothing here reaches Slack or Discord.

type ChatHandlers = Pick<CommandHandlers, 'inspectCityChat' | 'inspectCityGithub' | 'saveSlackValues' | 'deleteSlackValues' | 'previewChatAction' | 'runChatAction'>

/** The settings that an earlier session would have saved. */
export function seedChatSettings({ chat }: Pick<DemoOptions, 'chat'>, storage: Storage = window.localStorage) {
  if (chat === 'off') return
  // The store itself must not be loaded here: it reads what is saved as soon as it loads.
  const cities = chat === 'unfinished' ? { [CITY_PATH]: { step: 'install', useCase: 'ask', app: 'slack', understood: true } } : {}
  storage.setItem(CHAT_SETTINGS_KEY, JSON.stringify({ state: { enabled: true, cities }, version: 1 }))
}

const SOURCE = 'https://github.com/gastownhall/gascity-packs/tree/main/slack-channel'
const PACK: ChatPack = { kind: 'slack_channel', name: 'slack', source: SOURCE, service_state: 'ready', service_reason: null }

function newChat(discord = sampleDiscord(false)): CityChat {
  return {
    city_path: CITY_PATH, city_name: CITY_NAME, environment_label: 'This computer', blocker: null, missing_tools: [], city_running: true,
    agents: ['harbor/reviewer', 'mayor'],
    slack: {
      state: 'not_set_up', pack: null, default_agent: null, connected: false, problem: null, detail: null, last_message: null, channels: [],
      values: { file: '~/.gc/secrets.env', bot_token: false, app_token: false, workspace: null, other_city: null, applied: false, private: true },
    },
    discord,
  }
}

function startingPoint(option: DemoOptions['chat']): CityChat {
  const chat = newChat(sampleDiscord(option === 'discord'))
  const { slack } = chat
  if (option === 'blocked') chat.blocker = 'no_service'
  if (option === 'unfinished' || option === 'running' || option === 'failed') Object.assign(slack.values, { bot_token: true, app_token: true, workspace: 'T0HARBOR1' })
  if (option === 'unfinished') slack.state = 'unfinished'
  if (option === 'running' || option === 'failed') {
    slack.pack = { ...PACK }
    slack.values.applied = true
    slack.default_agent = 'mayor'
    slack.channels = [{ id: 'C0HARBOR01', direct: false, agents: ['harbor/reviewer'] }]
    slack.last_message = { time: hoursAgo(26 / 60), channel: 'C0HARBOR01', agent: 'harbor/reviewer' }
    slack.state = option
    slack.connected = option === 'running'
  }
  if (option === 'failed') Object.assign(slack, { problem: 'app_token_refused', detail: 'apps.connections.open: invalid_auth' })
  return chat
}

const gc = (...args: string[]) => `gc --city ${CITY_PATH} ${args.join(' ')}`
const REFRESH = 'GC_SUPERVISOR_ENV=SLACK_BOT_TOKEN,SLACK_APP_TOKEN,SLACK_WORKSPACE_ID,SLACK_CHANNEL_INBOUND_TARGET,GC_CITY_NAME,GC_API_BASE_URL gc supervisor install'
const RESTARTS = 'The background service of Gas City restarts. Agents that are working keep their sessions.'

function planOf(action: ChatAction_Deserialize, chat: CityChat): ChatPlan & { done: string } {
  const workspace = chat.slack.values.workspace ?? ''
  const conversation = (channel: string) => ['--provider', 'slack', '--account-id', workspace, '--conversation-id', channel, '--kind', channel.startsWith('D') ? 'dm' : 'room']
  switch (action.kind) {
    case 'discord': return discordPlan(action.change, chat.discord)
    case 'github': return gitHubPlan(action.change)
    case 'set_up': return {
      command: [...(chat.slack.pack ? [] : [gc('import', 'add', SOURCE, '--name', 'slack', '--version', '0.1.2')]), REFRESH].join('\n'),
      changes: [
        `city.toml gets a default route: messages from Slack go to ${action.agent}.`,
        ...(chat.slack.pack ? [] : ['pack.toml and packs.lock of the city list the Slack Channel pack.']),
        'The background service of Gas City gets the values for Slack. It keeps all values it has.',
        RESTARTS,
      ],
      done: 'Slack is set up. The first start takes a few minutes, because the program is built on this computer.',
    }
    case 'restart': return { command: gc('service', 'restart', 'slack-channel'), changes: [], done: 'The Slack service was restarted.' }
    case 'connect': return {
      command: [`cd ${CITY_PATH}`, `gc slack ${action.channel.startsWith('D') ? 'bind-dm' : 'bind-room'} ${action.channel} ${action.agent}`, gc('extmsg', 'handoff', ...conversation(action.channel), '--to', action.agent)].join('\n'),
      changes: [], done: `Messages in ${action.channel} go to ${action.agent}.`,
    }
    case 'disconnect': return {
      command: [gc('service', 'restart', 'slack-channel'), gc('extmsg', 'unbind', ...conversation(action.channel))].join('\n'),
      changes: ['The channel is taken out of .gc/slack-channel/channel_mappings.json in the city.'],
      done: 'The channel is no longer connected. The bot still answers when it is mentioned there.',
    }
    case 'send_test': return {
      command: `cd ${CITY_PATH}\ngc slack publish-to-channel --channel ${action.channel} --body 'Test message from BeadSpec+.'`,
      changes: ['The message is visible to everyone in the channel.'], done: 'Slack accepted the message.',
    }
    case 'remove': return {
      command: [gc('import', 'remove', 'slack'), REFRESH].join('\n'),
      changes: [
        'The Slack Channel pack is taken out of pack.toml and packs.lock.', 'The default route for Slack is taken out of city.toml.',
        `The tokens and the workspace ID are deleted from ${chat.slack.values.file}.`, RESTARTS,
        'The list of connected channels and the log stay in the .gc folder of the city.',
      ],
      done: 'Slack was removed from this city.',
    }
  }
}

export function createChatHandlers(option: DemoOptions['chat']): ChatHandlers {
  let chat = startingPoint(option)
  const github = sampleGitHub()
  /** How often the page looked since the service was started: it connects, and then a message arrives. */
  let looks: number | null = null
  const cityAt = (path: string) => { if (path !== CITY_PATH) fail(`No city at ${path}`) }

  function start() {
    Object.assign(chat.slack, { state: 'starting', connected: false, problem: null, detail: null })
    looks = 0
  }

  function apply(action: ChatAction_Deserialize) {
    const { slack } = chat
    switch (action.kind) {
      case 'discord':
        applyDiscord(chat.discord, action.change)
        break
      case 'github':
        applyGitHub(github, action.change)
        break
      case 'set_up':
        slack.default_agent = action.agent
        slack.pack = { ...PACK, service_state: 'starting' }
        slack.values.applied = true
        start()
        break
      case 'restart':
        start()
        break
      case 'connect':
        slack.channels = [...slack.channels.filter(({ id }) => id !== action.channel), { id: action.channel, direct: action.channel.startsWith('D'), agents: [action.agent] }]
        break
      case 'disconnect':
        slack.channels = slack.channels.filter(({ id }) => id !== action.channel)
        break
      case 'remove':
        chat = newChat(chat.discord)
        looks = null
    }
  }

  return {
    inspectCityChat: path => {
      cityAt(path)
      const { slack } = chat
      if (looks !== null) {
        looks += 1
        if (looks === 2) Object.assign(slack, { state: 'running', connected: true, pack: { ...PACK } })
        if (looks === 4) {
          slack.last_message = { time: new Date().toISOString(), channel: 'C0HARBOR01', agent: slack.default_agent ?? 'mayor' }
          looks = null
        }
      }
      return chat
    },
    inspectCityGithub: path => {
      cityAt(path)
      return structuredClone(github)
    },
    saveSlackValues: (path, bot, app, workspace) => {
      cityAt(path)
      const { slack } = chat
      const { values } = slack
      Object.assign(values, { bot_token: values.bot_token || bot !== '', app_token: values.app_token || app !== '', workspace: workspace || values.workspace, applied: false, private: true })
      if (slack.state === 'not_set_up') slack.state = 'unfinished'
      if (slack.state === 'failed') Object.assign(slack, { state: 'unfinished', problem: null, detail: null })
      return chat
    },
    deleteSlackValues: path => {
      cityAt(path)
      Object.assign(chat.slack.values, { bot_token: false, app_token: false, workspace: null })
      if (!chat.slack.pack) chat.slack.state = 'not_set_up'
      return chat
    },
    previewChatAction: (path, action) => {
      cityAt(path)
      const { command, changes } = planOf(action, chat)
      return { command, changes }
    },
    runChatAction: (path, action, _token, confirmed) => {
      cityAt(path)
      const plan = planOf(action, chat)
      if (confirmed !== plan.command) return fail('The command changed since it was shown. Look at it again.')
      apply(action)
      return { succeeded: true, message: plan.done, output: '', chat: action.kind === 'github' ? null : chat }
    },
  }
}
