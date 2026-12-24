/** What the Slack app may do. Written for BeadSpec+ from the scopes that the pack documents. */
export const SLACK_PERMISSIONS: readonly { scope: string; means: string }[] = [
  { scope: 'app_mentions:read', means: 'Read messages that mention the bot.' },
  { scope: 'channels:history', means: 'Read messages in public channels that the bot is in.' },
  { scope: 'groups:history', means: 'Read messages in private channels that the bot is in.' },
  { scope: 'im:history', means: 'Read direct messages to the bot.' },
  { scope: 'mpim:history', means: 'Read group messages that the bot is in.' },
  { scope: 'chat:write', means: 'Post messages where the bot is a member.' },
  { scope: 'chat:write.customize', means: 'Show the name of the agent as the sender.' },
  { scope: 'reactions:write', means: 'Add emoji reactions.' },
]

export const PUBLIC_POSTING = { scope: 'chat:write.public', means: 'Post in every public channel, also without an invitation.' }

/** The text that Slack turns into an app. Socket Mode needs no public address. */
export function slackManifest(botName: string, everyPublicChannel: boolean): string {
  const scopes = SLACK_PERMISSIONS.map(({ scope }) => scope)
  if (everyPublicChannel) scopes.push(PUBLIC_POSTING.scope)
  return JSON.stringify({
    display_information: {
      name: botName,
      description: 'Connects Slack with the agents of a Gas City',
    },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: botName, always_online: true },
    },
    oauth_config: { scopes: { bot: scopes.sort() } },
    settings: {
      event_subscriptions: {
        bot_events: ['app_mention', 'message.channels', 'message.groups', 'message.im', 'message.mpim'],
      },
      interactivity: { is_enabled: false },
      org_deploy_enabled: false,
      socket_mode_enabled: true,
      token_rotation_enabled: false,
    },
  }, null, 2)
}

/** Slack accepts at most 35 characters for an app, and only these for a bot: a-z, 0-9, - _ and . */
export function botNameFor(city: string): string {
  const plain = city.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-').slice(0, 28).replace(/^[._-]+|[._-]+$/g, '')
  return `${plain || 'city'}-agents`
}
