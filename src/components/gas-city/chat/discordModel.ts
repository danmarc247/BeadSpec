import type { ChatAction, CityChat, DiscordBot, DiscordChange, DiscordMessage, DiscordReads, DiscordRoom } from '../../../bindings'

export const DISCORD_PACK = 'https://github.com/gastownhall/gascity-packs/tree/main/discord'
export const DISCORD_PORTAL = 'https://discord.com/developers/applications'

export const discordAction = (change: DiscordChange): ChatAction => ({ kind: 'discord', change })

const ID = /^\d{15,20}$/
const NUMBER = 'Use the number that Discord copies with Copy ID.'

export const idError = (value: string) => ID.test(value.trim()) ? undefined : NUMBER

/** Several IDs in one field, separated by spaces, commas or lines. */
export const idsOf = (value: string) => value.split(/[\s,]+/).filter(Boolean)
export const idsError = (value: string) => idsOf(value).every(id => ID.test(id)) ? undefined : NUMBER

export const botName = (name: string) => name || 'Main bot'

/** The permissions are to see channels, send messages, read their history, and create and use threads. */
export const inviteLink = ({ application_id }: DiscordBot) =>
  `https://discord.com/oauth2/authorize?client_id=${application_id}&scope=bot+applications.commands&permissions=${(1n << 10n) + (1n << 11n) + (1n << 16n) + (1n << 35n) + (1n << 38n)}`

/** The name of an agent for one of its sessions. */
export const agentOf = (chat: CityChat, session: string) =>
  chat.agents.find(agent => agent === session || agent.replace(/\//g, '--').replace(/\./g, '__') === session) ?? session

export const READS: Record<DiscordReads, string> = {
  mentions: 'Messages that mention the bot',
  named: 'Messages that name an agent',
  everything: 'All messages',
}

export function roomText(chat: CityChat, room: DiscordRoom): string {
  if (room.kind === 'launch') return room.default_agent ? `Every message starts ${room.default_agent}, or the agent it names` : 'A message starts the agent it names'
  const agents = room.agents.map(session => agentOf(chat, session)).join(', ')
  return room.kind === 'direct' ? `Direct messages go to ${agents}` : `${READS[room.reads]} go to ${agents}`
}

const OUTCOMES: Record<string, string> = {
  delivered: 'reached an agent',
  partial_failed: 'did not reach every agent of the channel',
  pending: 'is on its way to an agent',
  processing: 'is on its way to an agent',
  delivery_unknown: 'was sent to an agent, but Gas City did not confirm it',
  ignored_untargeted: 'named no agent, so no agent got it',
  rejected_targeting: 'named an agent that does not belong to the channel',
  rejected_policy: 'came from a server, channel or role that is not allowed',
  rejected_unbound: 'came from a channel that is not connected',
  ignored_empty: 'had no text. The Message Content Intent may be missing',
}

export const outcomeOf = ({ status }: DiscordMessage) => OUTCOMES[status] ?? 'did not reach an agent'

/** What is done, in the order of the setup. */
export function discordParts({ discord: { setup } }: CityChat) {
  return {
    pack: setup !== null,
    bot: setup?.bots.some(bot => bot.token) ?? false,
    room: (setup?.rooms.length ?? 0) > 0,
  }
}
