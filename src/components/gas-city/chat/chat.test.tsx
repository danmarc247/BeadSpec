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

  it('shows the Discord pack and offers no command of it', async () => {
    await show('discord')
    expect(text()).toContain('The city has the Discord pack')
    expect(findButton('Restart the service')).toBeUndefined()
    expect(button('Set up Slack')).toBeTruthy()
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

  it('names the Discord pack, its missing licence and its command, and runs nothing', async () => {
    const calls = await show('new', {}, 'app')
    await click(radio('BeadSpec+ explains it.'))
    await click(button('Continue'))
    await click(checkbox())
    await click(button('Continue'))
    expect(heading()).toBe('Set up Discord in a terminal')
    expect(text()).toContain('has no licence')
    expect(text()).toContain('import add https://github.com/gastownhall/gascity-packs/tree/main/discord --name discord')
    await click(button('Finish'))
    expect(calls.filter(({ command }) => /preview|run_chat|save_slack/.test(command))).toEqual([])
  })
})

describe('external conversations', () => {
  it('builds a Discord room setup with both allowlists and no token field', async () => {
    const calls = await show('discord')
    await type(field('Application ID'), '123456789012345678')
    await type(field('Public key'), 'a'.repeat(64))
    await type(field('Server ID'), '223456789012345678')
    await type(field('Channel ID'), '323456789012345678')
    await type(field('Named session'), 'agent;echo')
    expect(text()).not.toContain('discord import-app')
    await type(field('Named session'), 'sky')
    expect(text()).toContain('--guild-allowlist 223456789012345678 --channel-allowlist 323456789012345678')
    expect(text()).toContain('--bot-token-file "${DISCORD_TOKEN_FILE:?Set DISCORD_TOKEN_FILE first}"')
    expect(text()).toContain('discord bind-room --guild-id 223456789012345678 323456789012345678 sky')
    expect(calls.filter(({ command }) => /run_chat|change_city_binding/.test(command))).toEqual([])
  })

  it('requires confirmation before replacing a conversation destination', async () => {
    const chat = await inspected('new')
    const calls = await show('new', { changeCityBinding: () => null })
    await click(button('Manage routes'))
    await type(field('Provider'), 'telegram')
    await type(field('Conversation ID'), 'group-42')
    await click(button('Hand off…'))
    expect(text()).toContain('This replaces the current destination')
    const changes = () => calls.filter(({ command }) => command === 'change_city_binding')
    expect(changes()).toHaveLength(0)
    await click(button('Cancel'))
    expect(changes()).toHaveLength(0)
    await click(button('Hand off…'))
    await click(button('Hand off'))
    expect(changes()).toHaveLength(1)
    expect(changes()[0].args).toMatchObject({
      cityPath: CITY_PATH, change: { action: 'handoff', target: 'agent', name: chat.agents[0],
        conversation: { provider: 'telegram', account_id: 'default', conversation_id: 'group-42', kind: 'room' } },
    })
  })

  it('looks up routes by session and disconnects only the selected conversation', async () => {
    const conversation = { account_id: 'default', scope_id: 'harbor', provider: 'telegram', conversation_id: '42', kind: 'thread', parent_conversation_id: '12' }
    const calls = await show('new', {
      listCityBindings: () => [{ id: 'b1', conversation, session_id: 's1', agent_name: '' }],
      changeCityBinding: () => null,
    })
    await click(button('Manage routes'))
    expect(calls.some(({ command }) => command === 'list_city_bindings')).toBe(false)
    await type(field('Session ID'), 's1')
    await click(button('Find routes'))
    expect(calls.find(({ command }) => command === 'list_city_bindings')?.args).toEqual({ cityPath: CITY_PATH, sessionId: 's1' })
    await click(button('Disconnect route'))
    expect(text()).toContain('thread 42 in 12')
    await click(button('Disconnect'))
    expect(calls.find(({ command }) => command === 'change_city_binding')?.args).toEqual({
      cityPath: CITY_PATH, change: { action: 'unbind', target: 'session', name: 's1', conversation },
    })
  })
})
