import type { ExternalChat, ExternalConversation, ExternalConversation_Deserialize, ExternalConversationRow, ExternalMessage } from '../bindings'
import { hoursAgo } from './data'
import { fail, type CommandHandlers } from './ipc'

type ExternalHandlers = Pick<CommandHandlers, 'listExternalChat' | 'readExternalMessages' | 'changeCityBinding' | 'changeExternalGroup'>

const room = (conversation_id: string): ExternalConversation => ({ scope_id: 'port-city', provider: 'telegram', account_id: 'default', conversation_id, parent_conversation_id: '', kind: 'room' })
const SAID: [minutes: number, author: string, text: string][] = [
  [52, 'Rosa', 'Is the build green again?'],
  [51, 'gc-mayor', 'Yes. The importer test passed after the last merge.'],
  [18, 'Rosa', 'Good. Please send me the open questions for the berth list.'],
]
const MESSAGES: ExternalMessage[] = SAID.map(([minutes, author, text], i) => ({ sequence: i + 1, inbound: author === 'Rosa', author, is_bot: false, text, at: hoursAgo(minutes / 60), attachments: 0 }))

/** A bridge to a chat service that no pack covers. Changes stay in the sample. */
export function createExternalChatHandlers(): ExternalHandlers {
  const chat: ExternalChat = {
    adapters: [{ provider: 'telegram', account_id: 'default', name: 'Telegram bridge' }],
    sessions: [{ id: 'gc-mayor', name: 'mayor' }, { id: 'gc-coder-1', name: 'harbor/coder-1' }],
    conversations: [
      { conversation: room('4711'), route: { target: 'agent', name: 'mayor', since: hoursAgo(30) }, group: null, readers: [{ name: 'gc-mayor', read: 2 }], messages: MESSAGES.length },
      {
        conversation: room('4712'), route: null, readers: [], messages: 0,
        group: { id: 'gc-g1', default_handle: 'mayor', last_handle: null, participants: [{ handle: 'mayor', session_id: 'gc-mayor', session_name: 'mayor', public: false }] },
      },
    ],
    truncated: false,
  }
  function rowOf(asked: ExternalConversation_Deserialize): ExternalConversationRow {
    const conversation = { ...asked, parent_conversation_id: asked.parent_conversation_id ?? '' }
    const known = chat.conversations.find(row => JSON.stringify(row.conversation) === JSON.stringify(conversation))
    if (known) return known
    const row = { conversation, route: null, group: null, readers: [], messages: 0 }
    chat.conversations.push(row)
    return row
  }
  return {
    listExternalChat: () => chat,
    readExternalMessages: (_, { conversation_id }) => (conversation_id === '4711' ? MESSAGES : []),
    changeCityBinding: (_, { action, conversation, target, name }) => {
      rowOf(conversation).route = action === 'unbind' ? null : { target, name, since: hoursAgo(0) }
      return null
    },
    changeExternalGroup: (_, { conversation, handle, session_id, public: isPublic }) => {
      const row = rowOf(conversation)
      row.group ??= { id: `gc-g${conversation.conversation_id}`, default_handle: handle, last_handle: null, participants: [] }
      const session = chat.sessions.find(other => other.id === session_id)
      if (session_id && !session) fail(`No session ${session_id}`)
      row.group.participants = row.group.participants.filter(other => other.handle !== handle)
      if (session) row.group.participants.push({ handle, session_id: session.id, session_name: session.name, public: isPublic })
      return null
    },
  }
}
