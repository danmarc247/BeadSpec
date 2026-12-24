import type { AgentRow, CityChange, CitySummary, OrderRow, RigRow, RunRow, SessionRow } from '../../../bindings'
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
  /** The same in a terminal. Null where gc has no command for it. */
  command: string | null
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
export function sessionActions(city: string, session: Pick<SessionRow, 'id' | 'title' | 'state' | 'live' | 'provider'>, isBusy = false): CityAction[] {
  const { id, state, live, provider } = session
  const name = nameOf(session)
  if (state === 'closed') return []
  const command = (verb: string) => gcCommand(city, 'session', verb, id)
  const wake: CityAction = {
    label: 'Wake…', icon: 'Sunrise', change: { kind: 'wake_session', id }, done: `${name} is waking up.`, command: command('wake'),
    question: { title: `Wake ${name}?`, text: `The agent starts again. It continues its conversation if its provider supports that. ${costs(provider)}`, button: 'Wake' },
  }
  const whileLive: CityAction[] = [
    ...(isBusy ? [{ label: 'Stop what it does now', icon: 'CirclePause', change: { kind: 'stop_turn', id }, done: `${name} stopped and waits for a message.`, command: null } satisfies CityAction] : []),
    {
      label: 'Put to sleep', icon: 'Moon', change: { kind: 'sleep_session', id }, done: `${name} sleeps. Its conversation is kept.`,
      command: command('suspend'), undo: { change: { kind: 'wake_session', id }, done: `${name} is waking up.` },
    },
    {
      label: 'Restart…', icon: 'RotateCcw', change: { kind: 'restart_session', id }, done: `${name} was stopped. Gas City starts it again.`,
      command: command('kill'),
      question: {
        title: `Restart ${name}?`, button: 'Restart',
        text: 'The agent stops at once, also in the middle of a step. Gas City starts it again within a minute. It continues the conversation if its provider supports that, and otherwise begins a new one.',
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

type Order = Pick<OrderRow, 'name' | 'rig' | 'formula' | 'enabled' | 'from_pack'>

/** gc names an order of a rig "name:rig:rig-name", but takes the rig as an option. */
export const baseName = ({ name, rig }: Pick<OrderRow, 'name' | 'rig'>) =>
  rig !== null && name.endsWith(`:rig:${rig}`) ? name.slice(0, -`:rig:${rig}`.length) : name

export const runCommand = (city: string, order: Order, vars: Record<string, string> = {}) =>
  gcCommand(city, 'order', 'run', baseName(order), ...(order.rig === null ? [] : ['--rig', order.rig]), ...asVars(vars))

/** Values as gc takes them. */
export const asVars = (vars: Record<string, string>) => Object.entries(vars).flatMap(([name, value]) => ['--var', `${name}=${value}`])

export function runQuestion({ name, formula }: Order): Question {
  return {
    title: `Run ${name} now?`, button: 'Run now',
    text: formula
      ? `This starts the formula ${formula} and gives the work to an agent. ${costs(null)}`
      : 'This runs its script on this computer with your rights. BeadSpec+ shows what it writes. That can take up to five minutes.',
  }
}

/** Switches an order on or off. gc notes that in city.toml. */
export function orderSwitch({ name, formula, enabled, from_pack: isBuiltIn }: Order): CityAction {
  const on: CityChange = { kind: 'enable_order', name }
  const isOn = `${name} is on.`
  if (!enabled) {
    return {
      label: 'Turn on…', icon: 'Play', change: on, done: isOn, command: null,
      question: {
        title: `Turn on ${name}?`, button: 'Turn on',
        text: `It runs on its schedule again, and possibly right away if it missed a time. ${formula ? costs(null) : 'Its script runs on this computer.'}`,
      },
    }
  }
  const off: CityAction = {
    label: 'Turn off', icon: 'Pause', change: { kind: 'disable_order', name }, done: `${name} is off.`,
    command: null, undo: { change: on, done: isOn },
  }
  if (!isBuiltIn) return off
  return {
    ...off, label: 'Turn off…',
    question: { title: `Turn off ${name}?`, button: 'Turn off', text: 'This order comes with a pack. Many of them keep the city healthy, for example by restarting stuck agents or making backups. You can turn it on again here.' },
  }
}

export function cancelRunAction({ bead: { id, title } }: Pick<RunRow, 'bead'>): CityAction {
  const name = title ?? id
  return {
    label: 'Cancel run…', icon: 'CircleStop', change: { kind: 'cancel_run', id }, done: `${name} was cancelled.`,
    command: null,
    question: {
      title: `Cancel ${name}?`, button: 'Cancel run', isFinal: true,
      text: 'Unfinished steps are cancelled for good. An agent that works on one already may continue. Finished work is kept.',
    },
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
