import type { DiscordChange_Deserialize, DiscordChat, DiscordSetup } from '../bindings'
import { hoursAgo } from './data'
import { CITY_PATH } from './gascity'

const SOURCE = 'https://github.com/gastownhall/gascity-packs/tree/main/discord'
const FOLDER = '.gc/services/discord'
const SERVER = '223456789012345678'

const newSetup = (): DiscordSetup => ({ bots: [], rooms: [], fixes: [], address: null, last_message: null })

/** Discord in the invented city: with one bot and two channels, or without the pack. */
export function sampleDiscord(isSetUp: boolean): DiscordChat {
  const discord: DiscordChat = { pack: null, python: true, address: null, setup: null, rigs: ['harbor'] }
  if (!isSetUp) return discord
  applyDiscord(discord, { kind: 'install' })
  applyDiscord(discord, { kind: 'save_bot', name: '', application_id: '123456789012345678', public_key: '0123456789abcdef'.repeat(4), servers: [SERVER], channels: [], roles: [], with_token: true })
  applyDiscord(discord, { kind: 'connect', bot: '', server: SERVER, channel: '323456789012345678', agents: ['mayor', 'harbor/reviewer'], reads: 'named', between_agents: false })
  applyDiscord(discord, { kind: 'launch', server: SERVER, channel: '423456789012345678' })
  discord.setup!.last_message = { time: hoursAgo(0.4), channel: '323456789012345678', status: 'delivered' }
  return discord
}

const words = (...args: (string | false)[]) => ['gc', ...args.filter(arg => arg !== false)].map(arg => /^[\w./:=,@-]+$/.test(arg) ? arg : `'${arg}'`).join(' ')
const session = (agent: string) => agent.replace(/\//g, '--')

/** What the real plan says, for the same change. */
export function discordPlan(change: DiscordChange_Deserialize, { setup }: DiscordChat): { command: string; changes: string[]; done: string } {
  const plan = (commands: string[], changes: string[], done: string) => ({ command: [`cd ${CITY_PATH}`, ...commands].join('\n'), changes, done })
  const restart = words('service', 'restart', 'discord-gateway')
  const edit = (id: string) => ({ command: '', changes: [`The pack has no command for this. The entry ${id} is taken out of ${FOLDER}/data/config.json.`], done: 'The entry was removed.' })
  const bot = (name: string) => name ? ['--app', name] : []
  switch (change.kind) {
    case 'install': return plan([words('import', 'add', SOURCE, '--name', 'discord')], [
      'pack.toml and packs.lock of the city list the Discord pack.', 'The pack is downloaded from GitHub. It has no licence, and Gas City runs its programs as your user.',
    ], 'The city has the Discord pack.')
    case 'save_bot': {
      const lists = [['--guild-allowlist', change.servers], ['--channel-allowlist', change.channels], ['--role-allowlist', change.roles]] as const
      return plan([
        words('discord', 'import-app', ...bot(change.name), '--application-id', change.application_id, '--public-key', change.public_key,
          ...lists.flatMap(([flag, ids]) => (ids.length ? ids : ['']).flatMap(id => [flag, id])), ...(change.with_token ? ['--bot-token-file', '/dev/stdin'] : [])),
        restart,
      ], [
        ...(change.with_token ? [`The token is passed as input, so it is in no command. The pack stores it in ${FOLDER}/secrets, readable only for your user.`] : []),
        ...(lists.some(([, ids]) => ids.length) ? [] : ['There is no limit: everyone who can write to the bot can give work to the agents.']),
        'The Discord service connects again, which takes a few seconds.',
      ], 'The bot is saved.')
    }
    case 'forget_bot': return plan([restart], [`The bot is taken out of ${FOLDER}/data/config.json, and its token is deleted.`], 'The bot was removed from the city.')
    case 'connect': return plan([words('discord', 'bind-room', ...bot(change.bot), '--guild-id', change.server,
      change.reads === 'mentions' ? '--disable-ambient-read' : '--enable-ambient-read',
      change.reads === 'everything' ? '--allow-untargeted-ambient-delivery' : '--disallow-untargeted-ambient-delivery',
      change.between_agents ? '--enable-peer-fanout' : '--disable-peer-fanout', change.channel, ...change.agents.map(session))], [], `The channel ${change.channel} is connected with ${change.agents.join(', ')}.`)
    case 'connect_direct': return plan([words('discord', 'bind-dm', ...bot(change.bot), change.channel, session(change.agent))], [], `The direct messages go to ${change.agent}.`)
    case 'launch': return plan([words('discord', 'enable-room-launch', '--guild-id', change.server, change.channel)], [], `People can start agents in the channel ${change.channel}.`)
    case 'disconnect': case 'forget_fix': return edit(change.id)
    case 'test': return plan([words('discord', 'publish', ...bot(setup?.rooms.find(room => room.id === change.id)?.bot ?? ''), '--binding', change.id, '--body', 'Test message from BeadSpec+.')], ['The message is visible to everyone in the channel.'], 'Discord accepted the message.')
    case 'fix': return plan([change.channel ? words('discord', 'map-channel', change.server, change.channel, `${change.rig}/polecat`) : words('discord', 'map-rig', change.server, change.rig, `${change.rig}/polecat`)], [], `/gc fix starts work in ${change.rig}.`)
    case 'offer_command': return plan([words('discord', 'sync-commands', change.server)], ['Discord shows the command /gc on this server.'], 'Discord has the command /gc.')
    case 'restart': return plan([restart], ['The Discord service connects again, which takes a few seconds.'], 'The Discord service was restarted.')
    case 'remove': return plan([words('import', 'remove', 'discord')], ['The Discord pack is taken out of pack.toml and packs.lock.', `The tokens in ${FOLDER}/secrets are deleted.`, `The list of channels and the received messages stay in ${FOLDER}/data.`], 'Discord was removed from the city.')
  }
}

export function applyDiscord(discord: DiscordChat, change: DiscordChange_Deserialize) {
  const put = <T, K extends keyof T>(list: T[], key: K, entry: T) => {
    const at = list.findIndex(other => other[key] === entry[key])
    if (at < 0) list.push(entry)
    else list[at] = entry
  }
  if (change.kind === 'install') {
    discord.pack = { kind: 'discord', name: 'discord', source: SOURCE, service_state: 'ready', service_reason: null }
    discord.setup = newSetup()
    return
  }
  const { setup } = discord
  if (!setup) return
  switch (change.kind) {
    case 'save_bot': {
      const { with_token, kind: _, ...values } = change
      const before = setup.bots.find(({ name }) => name === change.name)
      put(setup.bots, 'name', { ...values, token: with_token || !!before?.token, state: 'ready', delivered: before?.delivered ?? 0, failed: 0 })
      break
    }
    case 'forget_bot':
      setup.bots = setup.bots.filter(({ name }) => name !== change.name)
      break
    case 'connect':
      put(setup.rooms, 'id', {
        id: `room:${change.channel}${change.bot && `@app:${change.bot}`}`, kind: 'room', bot: change.bot, server: change.server, channel: change.channel,
        agents: change.agents.map(session), default_agent: null, reads: change.reads, between_agents: change.between_agents,
      })
      break
    case 'connect_direct':
      put(setup.rooms, 'id', { id: `dm:${change.channel}`, kind: 'direct', bot: change.bot, server: '', channel: change.channel, agents: [session(change.agent)], default_agent: null, reads: 'mentions', between_agents: false })
      break
    case 'launch':
      put(setup.rooms, 'id', { id: `launch-room:${change.channel}`, kind: 'launch', bot: '', server: change.server, channel: change.channel, agents: [], default_agent: null, reads: 'mentions', between_agents: true })
      break
    case 'disconnect':
      setup.rooms = setup.rooms.filter(({ id }) => id !== change.id)
      break
    case 'fix':
      put(setup.fixes, 'id', { id: `${change.server}/${change.channel ?? change.rig}`, server: change.server, channel: change.channel, rig: change.rig })
      break
    case 'forget_fix':
      setup.fixes = setup.fixes.filter(({ id }) => id !== change.id)
      break
    case 'remove':
      Object.assign(discord, { pack: null, setup: null })
  }
}
