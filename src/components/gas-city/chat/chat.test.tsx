// @vitest-environment jsdom
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CityChat } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { CITY_PATH } from '../../../demo/gascity'
import { createHandlers } from '../../../demo/handlers'
import { createDispatcher, type CommandHandlers } from '../../../demo/ipc'
import { parseOptions } from '../../../demo/options'
import { createPluginHandlers } from '../../../demo/plugins'
import { DemoProject } from '../../../demo/project'
import { useProjectStore } from '../../../hooks/useProject'
import { useChatSettings } from '../../../stores/chatSettings'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { button, cleanupApps, click, findButton, renderApp, settle, type, type IpcCall } from '../../../test/renderApp'
import { GasCityView } from '../GasCityView'

const BOT = 'xoxb-made-up-0123456789'
const APP = 'xapp-made-up-0123456789'
const text = () => document.body.textContent ?? ''
const heading = () => document.querySelector('h1')?.textContent
const field = (label: string) => {
  const id = [...document.querySelectorAll('label')].find(el => el.textContent === label)?.htmlFor
  const input = id ? document.getElementById(id) : null
  if (!(input instanceof HTMLInputElement)) throw new Error(`No field ${label}`)
  return input
}
const radio = (name: string) => {
  const input = [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')].find(el => el.closest('label')?.textContent?.includes(name))
  if (!input) throw new Error(`No choice ${name}`)
  return input
}
const checkbox = () => document.querySelector<HTMLInputElement>('input[type=checkbox]')!

/** The view with the invented city. `change` alters what the first look finds. */
async function show(chat: string, handlers: Partial<CommandHandlers> = {}, step?: string): Promise<IpcCall[]> {
  const options = parseOptions(new URLSearchParams({ chat }))
  const calls: IpcCall[] = []
  const dispatch = createDispatcher({ ...createHandlers(options, new DemoProject(options)), ...handlers }, createPluginHandlers(options))
  mockIPC(async (command, payload) => {
    const args = (payload ?? {}) as Record<string, unknown>
    calls.push({ command, args })
    return structuredClone(await dispatch(command, args))
  }, { shouldMockEvents: true })
  useChatSettings.setState({ enabled: chat !== 'off', cities: {}, open: null, shown: false })
  if (step) useChatSettings.setState({ open: CITY_PATH, cities: { [CITY_PATH]: { step, useCase: 'ask', app: 'slack', understood: false } } })
  window.location.hash = encodeURIComponent(JSON.stringify({ view: 'gascity', gasCityTab: 'chat' }))
  await renderApp(<HashStateProvider><GasCityView /></HashStateProvider>)
  await settle()
  await settle()
  return calls
}

const inspected = async (option: string): Promise<CityChat> => {
  const options = parseOptions(new URLSearchParams({ chat: option }))
  return structuredClone(await createHandlers(options, new DemoProject(options)).inspectCityChat(CITY_PATH))
}
const CHAT_COMMAND = /chat|slack/

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.IntersectionObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof IntersectionObserver
  useProjectStore.setState({ activeProject: '/work/harbor', activeProjectId: 'harbor', connecting: null })
  useModuleSettingsStore.setState({ role: 'developer' })
})

afterEach(async () => {
  await cleanupApps()
  clearMocks()
  localStorage.clear()
})

describe('the tab', () => {
  it('is hidden and reads nothing while the switch is off', async () => {
    const calls = await show('off')
    expect([...document.querySelectorAll('[role=tab]')].map(tab => tab.textContent)).not.toContain('Chat')
    expect(calls.filter(({ command }) => CHAT_COMMAND.test(command))).toEqual([])
  })

  it('says what chat is good for, and when it is not needed', async () => {
    await show('new')
    expect(text()).toContain('Ask how the work is going')
    expect(text()).toContain('If you work alone at this computer, you do not need it.')
    await click(button('Set up chat'))
    expect(heading()).toBe('What is chat good for?')
  })

  it('goes on with an unfinished setup', async () => {
    await show('unfinished')
    expect(text()).toContain('Tokens and workspace ID are stored(done)')
    await click(button('Continue the setup'))
    expect(document.querySelector('[data-tour=chat-setup]')).not.toBeNull()
  })

  it('names the reason when chat cannot be set up here', async () => {
    await show('blocked')
    expect(text()).toContain('Start the city once')
    expect(text()).toContain(`gc start ${CITY_PATH}`)
    expect(button('Set up chat').hasAttribute('disabled')).toBe(true)
  })

  it('explains a failure and leads to its repair', async () => {
    await show('failed')
    expect(text()).toContain('Slack refused the app-level token')
    expect(text()).toContain('apps.connections.open: invalid_auth')
    await click(button('Change the values'))
    expect(heading()).toBe('Enter the tokens')
  })

  it('shows the command before the service restarts, and sends back the same one', async () => {
    const calls = await show('running')
    await click(button('Restart the service'))
    const shown = document.querySelector('[data-testid=chat-command]')?.textContent
    expect(shown).toContain(`gc --city ${CITY_PATH} service restart slack-channel`)
    expect(calls.some(({ command }) => command === 'run_chat_action')).toBe(false)
    await click(button('Restart'))
    expect(calls.find(({ command }) => command === 'run_chat_action')?.args).toMatchObject({ action: { kind: 'restart' }, confirmedCommand: expect.stringContaining('service restart') })
    expect(text()).toContain('The Slack service was restarted.')
  })

  it('only shows another Slack pack', async () => {
    const chat = await inspected('running')
    chat.slack.pack = { ...chat.slack.pack!, kind: 'slack_mini', name: 'slack-mini' }
    await show('new', { inspectCityChat: () => chat })
    expect(text()).toContain('This city uses the pack slack-mini')
    expect(findButton('Remove')).toBeUndefined()
  })

  it('keeps the last state when a later look fails', async () => {
    await show('new', { inspectCityChat: () => { throw 'gc did not answer' } })
    expect(text()).toContain('Could not read the chat settings of this city')
    expect(text()).toContain('gc did not answer')
  })
})

describe('the setup', () => {
  it('goes from the example to the first message', async () => {
    const calls = await show('new')
    await click(button('Set up chat'))
    await click(button('Continue'))
    expect(heading()).toBe('Slack or Discord?')
    await click(button('Continue'))

    expect(heading()).toBe('Who can write to the agents?')
    await click(button('Continue'))
    expect(text()).toContain('Confirm this before you go on.')
    await click(checkbox())
    await click(button('Continue'))

    expect(heading()).toBe('Create the Slack app')
    expect(text()).toContain('"socket_mode_enabled": true')
    await click(button('Continue'))

    expect(heading()).toBe('Enter the tokens')
    await type(field('Bot token'), BOT)
    await type(field('App-level token'), APP)
    await type(field('Workspace ID'), 'T0HARBOR1')
    await click(button('Save and continue'))

    expect(heading()).toBe('Connect the city with Slack')
    expect(text()).toContain('gc --city /home/dev/port-city import add')
    expect(text()).toContain('messages from Slack go to mayor')
    expect(calls.some(({ command }) => command === 'run_chat_action')).toBe(false)
    await click(button('Run the commands'))
    expect(text()).toContain('Slack is set up.')
    await click(button('Continue'))

    expect(heading()).toBe('Give channels their own agent')
    await type(field('Channel ID'), 'harbor')
    await click(button('Connect the channel'))
    expect(text()).toContain('A channel ID starts with C, G or D')
    await type(field('Channel ID'), 'C0HARBOR01')
    await click(button('Connect the channel'))
    expect(text()).toContain('slack bind-room C0HARBOR01 mayor')
    await click(button('Connect'))
    // The setup behind the dialog has a button with this name as well.
    await click([...document.querySelectorAll('[data-tour=chat-action] button')].find(el => el.textContent === 'Close')!)
    await click(button('Continue'))

    expect(heading()).toBe('Try it')
    // The bot can be invited once the service is connected.
    expect(text()).toContain('The first start takes a few minutes')
    expect(text()).not.toContain('/invite')
    await click(button('Finish without a test'))
    expect(document.querySelector('[data-tour=chat-setup]')).toBeNull()
    expect(document.querySelector('[data-tour=chat-channels]')?.textContent).toContain('C0HARBOR01')
  })

  it('refuses a token of the wrong kind before anything is sent', async () => {
    const calls = await show('new', {}, 'tokens')
    await type(field('Bot token'), APP)
    await type(field('App-level token'), BOT)
    await type(field('Workspace ID'), 'harbor')
    await click(button('Save and continue'))
    expect(text()).toContain('A bot token starts with xoxb-.')
    expect(text()).toContain('An app-level token starts with xapp-.')
    expect(text()).toContain('A workspace ID starts with T')
    expect(calls.some(({ command }) => command === 'save_slack_values')).toBe(false)
  })

  it('keeps no token in the window, in storage or in the address', async () => {
    await show('new', {}, 'tokens')
    const bot = field('Bot token')
    expect(bot.type).toBe('password')
    await type(bot, BOT)
    await type(field('App-level token'), APP)
    await type(field('Workspace ID'), 'T0HARBOR1')
    await click(button('Save and continue'))
    await click(button('Back'))
    expect(field('Bot token').value).toBe('')
    const kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href, useChatSettings.getState()])
    expect(kept).not.toMatch(/xoxb|xapp/)
  })

  it('shows why a value could not be stored, and stays', async () => {
    await show('new', { saveSlackValues: () => { throw 'The file ~/.gc/secrets.env is a link.' } }, 'tokens')
    await type(field('Bot token'), BOT)
    await type(field('App-level token'), APP)
    await type(field('Workspace ID'), 'T0HARBOR1')
    await click(button('Save and continue'))
    expect(text()).toContain('The file ~/.gc/secrets.env is a link.')
    expect(heading()).toBe('Enter the tokens')
  })

  it('links to missing programs before it runs anything', async () => {
    const chat = { ...await inspected('unfinished'), missing_tools: ['go', 'jq'] }
    await show('unfinished', { inspectCityChat: () => chat }, 'install')
    expect(text()).toContain('Install these programs first')
    expect(button('Install Go')).toBeTruthy()
    expect(findButton('Run the commands')).toBeUndefined()
    expect(button('Look again')).toBeTruthy()
  })

  it('can try again after a command failed', async () => {
    const calls = await show('unfinished', {
      runChatAction: () => ({ succeeded: false, message: 'gc import add failed.', output: 'could not reach github.com', chat: null }),
    }, 'install')
    await click(button('Run the commands'))
    expect(text()).toContain('could not reach github.com')
    await click(button('Try again'))
    expect(calls.filter(({ command }) => command === 'run_chat_action')).toHaveLength(2)
  })

  it('stops at the choice when another city has Slack', async () => {
    const chat = await inspected('new')
    chat.slack.values.other_city = 'other-city'
    await show('new', { inspectCityChat: () => chat }, 'app')
    expect(text()).toContain('The city other-city uses Slack on this computer already.')
    await click(button('Close'))
    expect(document.querySelector('[data-tour=chat-setup]')).toBeNull()
  })
})

describe('Discord', () => {
  const TOKEN = 'made-up.token_0123456789'
  const SERVER = '223456789012345678'
  const ROOM = '523456789012345678'
  const inside = (selector: string, name: string) => {
    const found = [...document.querySelectorAll(`${selector} button`)].find(other => other.textContent === name)
    if (!found) throw new Error(`No button ${name}`)
    return found
  }
  const run = async (label: string) => {
    await click(inside('[data-tour=chat-action]', label))
    await click(inside('[data-tour=chat-action]', 'Close'))
  }
  const changes = (calls: IpcCall[]) => calls.filter(({ command }) => command === 'run_chat_action').map(({ args }) => (args.action as { change: Record<string, unknown> }).change)
  const agent = (name: string) => [...document.querySelectorAll('fieldset label')].find(label => label.textContent === name)!.querySelector('input')!

  it('is set up from the pack to a connected channel', async () => {
    const calls = await show('new', {}, 'app')
    await click(radio('Slash commands need a public address'))
    await click(button('Continue'))
    await click(checkbox())
    await click(button('Continue'))
    expect(heading()).toBe('Add Discord to the city')
    expect(text()).toContain('without a licence')
    expect(text()).toContain('gc import add https://github.com/gastownhall/gascity-packs/tree/main/discord --name discord')
    expect(changes(calls)).toEqual([])
    await click(button('Run the commands'))
    await click(button('Continue'))

    expect(heading()).toBe('Create the bot')
    await type(field('Application ID'), 'harbor')
    await click(button('Add the bot…'))
    expect(text()).toContain('Use the number that Discord copies')
    expect(text()).toContain('Enter the bot token.')
    await type(field('Application ID'), '123456789012345678')
    await type(field('Public key'), 'a'.repeat(64))
    expect(field('Bot token').type).toBe('password')
    await type(field('Bot token'), TOKEN)
    await type(field('Allowed servers'), SERVER)
    await click(button('Add the bot…'))
    expect(text()).toContain('--bot-token-file /dev/stdin')
    await run('Save')
    expect(calls.find(({ command, args }) => command === 'run_chat_action' && args.token)?.args.token).toBe(TOKEN)
    // Only the one call that saves the token has it.
    expect(calls.filter(({ args }) => JSON.stringify(args).includes(TOKEN))).toHaveLength(1)
    expect(document.body.innerHTML + JSON.stringify([{ ...localStorage }, useChatSettings.getState()])).not.toContain(TOKEN)
    await click(button('Continue'))

    expect(heading()).toBe('Connect channels')
    expect(field('Server ID').value).toBe(SERVER)
    await type(field('Channel ID'), ROOM)
    await click(agent('mayor'))
    await click(button('Connect…'))
    await run('Connect')
    expect(changes(calls).pop()).toEqual({ kind: 'connect', bot: '', server: SERVER, channel: ROOM, agents: ['harbor/reviewer', 'mayor'], reads: 'mentions', between_agents: false })
    expect(document.querySelector('[aria-label="Discord channels"]')?.textContent).toContain('Messages that mention the bot go to harbor/reviewer, mayor')
    await click(button('Continue'))
    expect(heading()).toBe('Try it')
    await click(button('Finish without a test'))
    expect(document.querySelector('[data-tour=chat-discord]')?.textContent).toContain(ROOM)
  })

  it('changes and disconnects channels, and asks first', async () => {
    const calls = await show('discord')
    expect(text()).toContain('Messages that name an agent go to mayor, harbor/reviewer')
    expect(text()).toContain('A message starts the agent it names')
    expect(text()).toContain('The last message')
    await click(document.querySelector('[aria-label="Change 323456789012345678"]')!)
    await click(agent('harbor/reviewer'))
    await click(button('Save…'))
    await run('Save')
    expect(changes(calls)).toEqual([{ kind: 'connect', bot: '', server: SERVER, channel: '323456789012345678', agents: ['mayor'], reads: 'named', between_agents: false }])
    await click(document.querySelector('[aria-label="Disconnect 323456789012345678"]')!)
    expect(changes(calls)).toHaveLength(1)
    expect(text()).toContain('is taken out of .gc/services/discord/data/config.json')
    await run('Disconnect')
    expect(document.querySelector('[aria-label="Disconnect 323456789012345678"]')).toBeNull()
  })

  it('keeps the stored token when the limits change', async () => {
    const calls = await show('discord')
    await click(document.querySelector('[aria-label="Change Main bot"]')!)
    await type(field('Allowed roles'), '623456789012345678, 723456789012345678')
    await click(button('Save…'))
    expect(text()).not.toContain('--bot-token-file')
    await run('Save')
    expect(changes(calls)[0]).toMatchObject({ kind: 'save_bot', name: '', servers: [SERVER], roles: ['623456789012345678', '723456789012345678'], with_token: false })
    expect(text()).toContain('Limited to 1 server, 2 roles')
  })

  it('says why messages cannot arrive, and what the pack lacks', async () => {
    const chat = await inspected('discord')
    chat.discord.address = 'slack'
    chat.discord.rigs = []
    await show('discord', { inspectCityChat: () => chat })
    expect(text()).toContain('messages from Discord do not reach the agents')
    expect(text()).toContain('No rig of this city has an agent named polecat')
    await cleanupApps()
    chat.discord.setup = null
    chat.discord.pack!.name = 'chat'
    await show('discord', { inspectCityChat: () => chat })
    expect(text()).toContain('The pack was added as chat.')
  })

  it('does not start without Python', async () => {
    const chat = await inspected('new')
    chat.discord.python = false
    await show('new', { inspectCityChat: () => chat }, 'app')
    await click(radio('Slash commands need a public address'))
    await click(button('Continue'))
    await click(checkbox())
    await click(button('Continue'))
    expect(text()).toContain('Python 3.11 or newer')
    expect(findButton('Run the commands')).toBeUndefined()
    expect(button('Look again')).toBeTruthy()
  })
})

describe('external conversations', () => {
  const options = (label: string) => {
    const id = [...document.querySelectorAll('label')].find(el => el.textContent === label)?.htmlFor
    return [...document.getElementById(id!)!.querySelectorAll('option')].map(option => option.textContent)
  }
  const choose = async (label: string, value: string) => {
    const id = [...document.querySelectorAll('label')].find(el => el.textContent === label)!.htmlFor
    const select = document.getElementById(id) as HTMLSelectElement
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }
  const changes = (calls: IpcCall[]) => calls.filter(({ command }) => /^change_/.test(command))
  const open = async (handlers: Partial<CommandHandlers> = {}) => {
    const calls = await show('new', handlers)
    expect(calls.some(({ command }) => command === 'list_external_chat')).toBe(false)
    await click(button('Show conversations'))
    await settle()
    return calls
  }

  it('lists what is known and asks before a route is replaced or removed', async () => {
    const calls = await open()
    expect(text()).toContain('Telegram bridge')
    expect(text()).toContain('Messages go to mayor')
    await click(button('Change route'))
    await choose('Agent', 'harbor/reviewer')
    await click(button('Change route…'))
    expect(text()).toContain('This replaces mayor')
    await click(button('Cancel'))
    expect(changes(calls)).toEqual([])
    await click(button('Change route…'))
    const conversation = { scope_id: 'port-city', provider: 'telegram', account_id: 'default', conversation_id: '4711', parent_conversation_id: '', kind: 'room' }
    await click([...document.querySelectorAll('[role=dialog] button')].find(other => other.textContent === 'Change route')!)
    await settle()
    expect(changes(calls)[0].args).toEqual({ cityPath: CITY_PATH, change: { action: 'handoff', target: 'agent', name: 'harbor/reviewer', conversation } })
    expect(text()).toContain('Messages go to harbor/reviewer')
    await click(button('Disconnect…'))
    await click(button('Disconnect'))
    await settle()
    expect(changes(calls)[1].args).toEqual({ cityPath: CITY_PATH, change: { action: 'unbind', target: 'agent', name: 'harbor/reviewer', conversation } })
  })

  it('offers known adapters, conversations and sessions when it connects', async () => {
    const calls = await open()
    expect(options('Adapter')).toEqual(['Telegram bridge (telegram, default)', 'Another adapter'])
    expect(options('Conversation')).toHaveLength(3)
    await type(field('Conversation ID'), '99')
    await choose('Conversation type', 'thread')
    await type(field('Parent conversation ID (optional)'), '4711')
    await choose('Route to', 'session')
    expect(options('Session')).toEqual(['mayor', 'harbor/coder-1'])
    await click(button('Connect…'))
    expect(text()).toContain('Their messages may reach its AI provider')
    await click([...document.querySelectorAll('[role=dialog] button')].find(other => other.textContent === 'Connect')!)
    await settle()
    expect(changes(calls)[0].args.change).toMatchObject({ action: 'bind', target: 'session', name: 'gc-mayor', conversation: { provider: 'telegram', conversation_id: '99', parent_conversation_id: '4711', kind: 'thread' } })
  })

  it('shows who takes part and what was said', async () => {
    const calls = await open()
    const [routed, grouped] = [...document.querySelectorAll('button')].filter(other => other.textContent === 'Messages and participants')
    await click(routed)
    await settle()
    expect(calls.find(({ command }) => command === 'read_external_messages')?.args).toMatchObject({ limit: 50 })
    expect(text()).toContain('The importer test passed')
    expect(text()).toContain('mayor has read 2 of 3')
    expect(text()).toContain('the group is not used')
    await click(routed)
    await click(grouped)
    await settle()
    await type(field('Name in the conversation'), 'Coder')
    await choose('Session', 'gc-coder-1')
    await click(button('Add participant…'))
    await click(button('Add'))
    await settle()
    expect(changes(calls)[0].args.change).toMatchObject({ group_id: 'gc-g1', handle: 'coder', session_id: 'gc-coder-1', public: false })
    await click(button('Remove coder'))
    await click(button('Remove'))
    await settle()
    expect(changes(calls)[1].args.change).toMatchObject({ group_id: 'gc-g1', handle: 'coder', session_id: null })
  })

  it('says what to do without an adapter and shows a failure', async () => {
    await open({ listExternalChat: () => ({ adapters: [], conversations: [], sessions: [], truncated: false }) })
    expect(text()).toContain('No adapter is registered')
    expect(field('Provider').value).toBe('')
    await cleanupApps()
    await open({ listExternalChat: () => { throw new Error('the supervisor did not answer') } })
    expect(text()).toContain('the supervisor did not answer')
  })
})
