/** Lifecycle actions: what an agent does at the steps of a change. */
import type { ActionDefinition, ActionSettings, ActionTrigger } from '../../bindings'

/** The steps that OpenSpec's own instructions pay attention to, in their order. */
export const HOOKS: ReadonlyArray<readonly [hook: string, label: string]> = [
  ['change.create.before', 'Before a change is created'],
  ['change.create.completed', 'After a change is created'],
  ['change.apply.before', 'Before the tasks of a change are started'],
  ['change.apply.completed', 'After the tasks of a change are done'],
  ['change.archive.before', 'Before a change is archived'],
  ['change.archive.completed', 'After a change is archived'],
]
const CUSTOM = 'custom.'

export const hookLabel = (hook: string) =>
  HOOKS.find(([id]) => id === hook)?.[1] ?? `Own step “${hook.startsWith(CUSTOM) ? hook.slice(CUSTOM.length) : hook}”`

export const modeLabel = (mode: string) => mode === 'auto' ? 'Runs without asking' : 'Asks first'

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const isOwnHook = (hook: string) => hook.startsWith(CUSTOM)
const isHook = (hook: string) => HOOKS.some(([id]) => id === hook)
  || (isOwnHook(hook) && hook.slice(CUSTOM.length).split('.').every(part => KEBAB.test(part)))

/** "Run the tests!" as `run-the-tests`, unless the name is taken. */
export function suggestActionId(title: string, taken: readonly string[]): string {
  const words = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
  const id = words.slice(0, 6).join('-') || 'action'
  for (let n = 1; ; n++) {
    const name = n === 1 ? id : `${id}-${n}`
    if (!taken.includes(name)) return name
  }
}

export interface ActionDraft extends ActionDefinition { triggers: ReadonlyArray<Pick<ActionTrigger, 'hook' | 'mode'>> }

/** What has to be corrected before the action can be saved, or null. */
export function draftProblem({ title, instructions, triggers }: ActionDraft): string | null {
  if (!title.trim()) return 'Enter a title.'
  if (!instructions.trim()) return 'Enter the instructions for the agent.'
  const wrong = triggers.find(({ hook }) => !isHook(hook))
  if (wrong) return 'The name of an own step has lowercase words with hyphens, for example security-review.'
  if (new Set(triggers.map(({ hook }) => hook)).size < triggers.length) return 'The same step is chosen twice.'
  return null
}

/** The settings with this action added or changed. A trigger that stays keeps its place in the order. */
export function withAction({ actions, triggers }: ActionSettings, { triggers: wanted, ...action }: ActionDraft): ActionSettings {
  const left = new Map(wanted.map(({ hook, mode }) => [hook, mode]))
  const kept = triggers.flatMap(trigger => {
    if (trigger.action !== action.id) return [trigger]
    const mode = left.get(trigger.hook)
    left.delete(trigger.hook)
    return mode === undefined ? [] : [{ ...trigger, mode }]
  })
  return {
    actions: actions.some(({ id }) => id === action.id) ? actions.map(other => (other.id === action.id ? action : other)) : [...actions, action],
    triggers: [...kept, ...[...left].map(([hook, mode]) => ({ hook, action: action.id, mode }))],
  }
}

export const withoutAction = ({ actions, triggers }: ActionSettings, id: string): ActionSettings => ({
  actions: actions.filter(action => action.id !== id), triggers: triggers.filter(trigger => trigger.action !== id),
})

/** The settings with this action one place earlier among the actions of the step. */
export function movedUp({ actions, triggers }: ActionSettings, hook: string, id: string): ActionSettings {
  const at = triggers.findIndex(trigger => trigger.hook === hook && trigger.action === id)
  const before = triggers.reduce((found, trigger, i) => (i < at && trigger.hook === hook ? i : found), -1)
  if (at < 0 || before < 0) return { actions, triggers }
  const next = [...triggers]
  ;[next[before], next[at]] = [triggers[at], triggers[before]]
  return { actions, triggers: next }
}
