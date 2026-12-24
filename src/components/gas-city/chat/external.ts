import type { ExternalChat, ExternalConversation } from '../../../bindings'

const KINDS: Record<string, string> = { room: 'room', dm: 'direct message', thread: 'thread' }

export function describeConversation(c: ExternalConversation) {
  const parent = c.parent_conversation_id ? ` in ${c.parent_conversation_id}` : ''
  return `${c.provider}, ${KINDS[c.kind] ?? c.kind} ${c.conversation_id}${parent} (account ${c.account_id}, scope ${c.scope_id})`
}

/** An agent route is stored with the name of the agent in place of a session ID. */
export const sessionName = ({ sessions }: ExternalChat, id: string) => sessions.find(session => session.id === id)?.name ?? id
