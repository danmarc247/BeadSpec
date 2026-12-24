import type { Wording } from '../help'

/** Where stores/chatSettings.ts saves. It never holds a token. */
export const CHAT_SETTINGS_KEY = 'beadspec:chat-settings'

export type ChatApp = 'slack' | 'discord'

export interface ChatLine {
  /** `you` is a person of the team, anything else is an agent. */
  from: string
  text: string
}

export interface UseCase {
  id: string
  title: string
  why: Wording
  /** What has to be true for it to work. */
  needs: Wording
  place: string
  lines: readonly ChatLine[]
  /** The only app that has it. */
  only?: ChatApp
}

export const USE_CASES: readonly UseCase[] = [
  {
    id: 'ask',
    title: 'Ask how the work is going',
    why: 'The question reaches the city from a phone or another computer. BeadSpec+ does not have to be open.',
    needs: {
      manager: 'Mention the bot in any channel it was invited to. The default agent answers.',
      developer: 'A mention in a channel without an agent goes through the default route to the named session chosen in the setup.',
    },
    place: '#general',
    lines: [
      { from: 'you', text: '@port-city-agents How far is the booking form?' },
      { from: 'mayor', text: '5 of 8 issues are closed. The payment page waits for a decision about refunds.' },
    ],
  },
  {
    id: 'answer',
    title: 'Answer an agent that waits',
    why: 'An agent that has a question stops until it gets an answer. In a chat, the answer can come within minutes.',
    needs: {
      manager: 'A developer has to tell the agent to ask in the channel. Without that, questions appear in Needs you as before.',
      developer: 'The prompt of the agent has to tell it to post questions with `gc slack publish-to-channel`. Questions in Needs you stay as they are.',
    },
    place: '#harbor',
    lines: [
      { from: 'harbor/reviewer', text: 'Should the form accept a booking without a phone number?' },
      { from: 'you', text: 'Yes. Make the number optional.' },
      { from: 'harbor/reviewer', text: 'Done. The change is in harbor-9k2.' },
    ],
  },
  {
    id: 'team',
    title: 'Give a channel its own agent',
    why: 'The team of a project writes in its own channel, and the agent of that project gets every message without a mention.',
    needs: {
      manager: 'One agent per channel. Everyone in the channel can give it work.',
      developer: 'One conversation has one named session. The setup binds it in the pack and in Gas City.',
    },
    place: '#harbor',
    lines: [
      { from: 'you', text: 'The date picker shows the wrong month on phones.' },
      { from: 'harbor/reviewer', text: 'I created harbor-a41 for it, priority 1.' },
    ],
  },
  {
    id: 'follow',
    title: 'Let others follow the progress',
    why: 'People who do not use BeadSpec+ read in their chat what was finished.',
    needs: {
      manager: 'A developer has to tell an agent what to post and when.',
      developer: 'An agent posts with `gc slack publish-to-channel`, for example from an order that runs every evening.',
    },
    place: '#harbor',
    lines: [
      { from: 'mayor', text: 'Closed today: harbor-9k2.3 and harbor-9k2.4. The booking form is at 7 of 8.' },
    ],
  },
  {
    id: 'slash',
    title: 'Start a fix with a command',
    why: 'A form in the chat asks for a summary and hands the work to the agents of a project.',
    needs: {
      manager: 'Works in Discord only.',
      developer: 'Works in Discord only: `/gc fix` opens a form and starts a formula. Discord needs a public address for it.',
    },
    place: '#harbor',
    only: 'discord',
    lines: [
      { from: 'you', text: '/gc fix harbor' },
      { from: 'mayor', text: 'Started: “Wrong month in the date picker”.' },
    ],
  },
]
