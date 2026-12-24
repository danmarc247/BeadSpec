import type { AgentRow, CityChange, CitySummary, RigRow, SessionRow } from '../../../bindings'
import type { IconName } from '../../ui/Icon'
import { folderOf, gcCommand, shellCommand } from '../shared/commands'

/** What a user confirms before it happens. */
export interface Question {
  title: string
  text: string
  button: string
  /** Cannot be taken back. */
  isFinal?: boolean
}

type PowerChange = { kind: 'start' | 'stop' }

export const isPower = (change: CityChange | PowerChange): change is PowerChange => change.kind === 'start' || change.kind === 'stop'

export interface CityAction {
  label: string
  icon: IconName
  /** Starting and stopping takes minutes and goes through gc, everything else through its service. */
  change: CityChange | PowerChange
  /** Shown when it is done. */
  done: string
  /** The same in a terminal. */
  command: string
  /** Without a question the action happens at once and can be undone. */
  question?: Question
  undo?: { change: CityChange; done: string }
}

export const nameOf = (session: Pick<SessionRow, 'title' | 'id'>) => session.title ?? session.id

/** An agent of a pool cannot be paused alone. */
export function agentAction(city: string, { name, pool, state, provider }: Pick<AgentRow, 'name' | 'pool' | 'state' | 'provider'>): CityAction {
  const agent = pool ?? name
  const all = pool ? `All agents of ${pool}` : agent
  const [are, their, they] = pool ? ['are', 'their', 'They finish'] : ['is', 'its', 'It finishes']
  const paused = `${all} ${are} paused. ${they} ${their} current work.`
  const resumed = `${all} can take work again.`
  const pause: CityChange = { kind: 'pause_agent', name: agent }
  const resume: CityChange = { kind: 'resume_agent', name: agent }
  if (state !== 'suspended') {
    return {
      label: pool ? `Pause all of ${pool}` : 'Pause agent', icon: 'Pause', change: pause, done: paused,
      command: gcCommand(city, 'agent', 'suspend', agent), undo: { change: resume, done: resumed },
    }
  }
  return {
    label: pool ? `Resume all of ${pool}…` : 'Resume agent…', icon: 'Play', change: resume, done: resumed,
    command: gcCommand(city, 'agent', 'resume', agent),
    question: { title: `Resume ${agent}?`, text: `It takes waiting work and starts on it. ${costs(provider)}`, button: 'Resume' },
  }
}

const costs = (provider: string | null) => `This uses your ${provider ? `${provider} account` : 'accounts'} and can cost money.`

/** What can be done with a session in its present state. */
export function sessionActions(city: string, session: Pick<SessionRow, 'id' | 'title' | 'state' | 'live' | 'provider'>): CityAction[] {
  const { id, state, live, provider } = session
  const name = nameOf(session)
  if (state === 'closed') return []
  const command = (verb: string) => gcCommand(city, 'session', verb, id)
  const wake: CityAction = {
    label: 'Wake…', icon: 'Sunrise', change: { kind: 'wake_session', id }, done: `${name} is waking up.`, command: command('wake'),
    question: { title: `Wake ${name}?`, text: `The agent starts again and continues its conversation. ${costs(provider)}`, button: 'Wake' },
  }
  const whileLive: CityAction[] = [
    {
      label: 'Put to sleep', icon: 'Moon', change: { kind: 'sleep_session', id }, done: `${name} sleeps. Its conversation is kept.`,
      command: command('suspend'), undo: { change: { kind: 'wake_session', id }, done: `${name} is waking up.` },
    },
    {
      label: 'Restart…', icon: 'RotateCcw', change: { kind: 'restart_session', id }, done: `${name} was stopped. Gas City starts it again.`,
      command: command('kill'),
      question: {
        title: `Restart ${name}?`, button: 'Restart',
        text: 'The agent stops at once, also in the middle of a step. Gas City starts it again within a minute, with the same conversation.',
      },
    },
  ]
  return [
    ...(live ? whileLive : [wake]),
    {
      label: 'End conversation…', icon: 'CircleStop', change: { kind: 'close_session', id }, done: `The conversation of ${name} has ended.`,
      command: command('close'),
      question: {
        title: `End the conversation of ${name}?`, button: 'End conversation', isFinal: true,
        text: 'The agent stops, and this conversation cannot be opened again. Finished work is kept. To stop it for a while, put it to sleep instead.',
      },
    },
  ]
}

export function rigAction(city: string, { name, suspended }: Pick<RigRow, 'name' | 'suspended'>): CityAction {
  const paused = `${name} is paused. Its agents finish their current work.`
  const resumed = `The agents of ${name} can take work again.`
  const pause: CityChange = { kind: 'pause_rig', name }
  const resume: CityChange = { kind: 'resume_rig', name }
  return suspended
    ? {
        label: 'Resume…', icon: 'Play', change: resume, done: resumed, command: gcCommand(city, 'rig', 'resume', name),
        question: { title: `Resume ${name}?`, text: `Its agents take waiting work and start on it. ${costs(null)}`, button: 'Resume' },
      }
    : { label: 'Pause', icon: 'Pause', change: pause, done: paused, command: gcCommand(city, 'rig', 'suspend', name), undo: { change: resume, done: resumed } }
}

export function cityAction({ name, path }: Pick<CitySummary, 'name' | 'path'>, isPaused: boolean): CityAction {
  const resumed = `The agents of ${name} can take work again.`
  return isPaused
    ? {
        label: 'Resume city…', icon: 'Play', change: { kind: 'resume_city' }, done: resumed, command: gcCommand(path, 'resume'),
        question: { title: `Resume ${name}?`, text: `Its agents take waiting work and start on it. ${costs(null)}`, button: 'Resume' },
      }
    : {
        label: 'Pause city', icon: 'Pause', change: { kind: 'pause_city' }, done: `${name} is paused. Its agents finish their current work.`,
        command: gcCommand(path, 'suspend'), undo: { change: { kind: 'resume_city' }, done: resumed },
      }
}

export function powerAction({ name, path, state }: Pick<CitySummary, 'name' | 'path' | 'state'>): CityAction {
  const isOn = state === 'running' || state === 'starting' || state === 'api_unreachable'
  if (isOn) {
    return {
      label: 'Stop city…', icon: 'Power', change: { kind: 'stop' }, done: `${name} is off.`, command: shellCommand('gc', 'stop', folderOf(path)),
      question: {
        title: `Stop ${name}?`, button: 'Stop city',
        text: 'All its agents stop at once, also in the middle of a step, and so do its databases. Issues and conversations are kept. The city no longer starts together with Gas City until you start it here again. To let the agents finish first, pause the city instead.',
      },
    }
  }
  const others = state === 'supervisor_off' ? ' Gas City itself is off too. It starts as well, and with it every other city registered on this computer.' : ''
  return {
    label: 'Start city…', icon: 'Power', change: { kind: 'start' }, done: `${name} is running.`, command: shellCommand('gc', 'start', folderOf(path)),
    question: {
      title: `Start ${name}?`, button: 'Start city',
      text: `Its agents start and take waiting work without asking again. ${costs(null)}${others} Starting can take a few minutes.`,
    },
  }
}
