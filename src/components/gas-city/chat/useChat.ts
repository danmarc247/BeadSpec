import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChatAction, ChatState, CityChat } from '../../../bindings'
import { commands, unwrap } from '../../../ipc'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { wordingFor, type Wording } from '../../../lib/help'
import { GAS_CITY_KEY } from '../useGasCity'
import { useCity } from '../shared/cityContext'

/** How often the state is read again. A state that a person waits for changes within seconds. */
const POLL_MS: Record<ChatState, number | false> = {
  not_set_up: false, unfinished: false, city_stopped: false, starting: 5_000, running: 60_000, failed: 30_000,
}
const WATCH_MS = 3_000

export const chatKey = (city: string) => [GAS_CITY_KEY, 'chat', city]

/** What is set up for chat in the city on screen. `watch` is for the page that waits for a message. */
export function useCityChat(watch = false) {
  const { city } = useCity()
  return useQuery({
    queryKey: chatKey(city.path),
    queryFn: () => unwrap(commands.inspectCityChat(city.path)),
    refetchInterval: ({ state: { data } }) => {
      if (watch) return WATCH_MS
      if (!data) return false
      return POLL_MS[data.slack.state] || (data.discord.setup?.bots.length ? POLL_MS.running : false)
    },
    retry: false,
  })
}

/** Puts an answer that a change brought along on every page that shows the city. */
export function useKeepChat() {
  const { city } = useCity()
  const client = useQueryClient()
  return (chat: CityChat | null) => {
    if (chat) client.setQueryData(chatKey(city.path), chat)
    else void client.invalidateQueries({ queryKey: chatKey(city.path) })
  }
}

/**
 * The commands of an action, and the way to run them after they were shown. With `isHeld`, the
 * caller puts the new state on the page itself.
 */
export function useChatAction(action: ChatAction | null, { token = '', isHeld = false } = {}) {
  const { city } = useCity()
  const keep = useKeepChat()
  const client = useQueryClient()
  const planKey = ['chat-plan', city.path, action]
  const plan = useQuery({
    queryKey: planKey,
    queryFn: () => unwrap(commands.previewChatAction(city.path, action!)),
    enabled: action !== null,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const run = useMutation({
    mutationFn: (command: string) => unwrap(commands.runChatAction(city.path, action!, token, command)),
    onSuccess: result => {
      if (!isHeld) keep(result.chat)
      // Some of the commands may have run, so a second try can need fewer.
      if (!result.succeeded) void client.invalidateQueries({ queryKey: planKey })
    },
  })
  return { plan, run }
}

export function useWording() {
  const role = useModuleSettingsStore(state => state.role)
  return (text: Wording) => wordingFor(text, role)
}
