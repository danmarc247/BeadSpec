import type { AgentState, CityState } from '../../../bindings'
import type { IconName } from '../../ui/Icon'

/** Tints that keep readable text in both themes. The meaning is always also in words. */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export const TONE_BOX: Record<Tone, string> = {
  neutral: 'border-(--color-border) bg-(--color-surface-hi)/60 text-(--color-fg-muted)',
  info: 'border-(--color-info)/40 bg-(--color-info)/10 text-(--color-fg)',
  success: 'border-(--color-success)/40 bg-(--color-success)/10 text-(--color-fg)',
  warning: 'border-(--color-warning)/40 bg-(--color-warning)/10 text-(--color-fg)',
  danger: 'border-(--color-danger)/40 bg-(--color-danger)/10 text-(--color-fg)',
}

export const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-(--color-fg-subtle)',
  info: 'text-(--color-info)',
  success: 'text-(--color-success)',
  warning: 'text-(--color-warning)',
  danger: 'text-(--color-danger)',
}

export const CITY_STATE: Record<CityState, { label: string; tone: Tone }> = {
  running: { label: 'Running', tone: 'success' },
  starting: { label: 'Starting', tone: 'info' },
  stopped: { label: 'Stopped', tone: 'neutral' },
  supervisor_off: { label: 'Not running', tone: 'neutral' },
  api_unreachable: { label: 'Not answering', tone: 'warning' },
  remote: { label: 'On another computer', tone: 'info' },
  missing: { label: 'Folder missing', tone: 'danger' },
}

export const AGENT_STATE: Record<AgentState, { label: string; tone: Tone; icon: IconName; help: string }> = {
  working: { label: 'Working', tone: 'info', icon: 'Zap', help: 'Running, with a bead in progress' },
  idle: { label: 'Idle', tone: 'success', icon: 'Coffee', help: 'Running, but not working on a bead' },
  stopped: { label: 'Not running', tone: 'neutral', icon: 'CircleDashed', help: 'Gas City starts it when there is work, or it is off' },
  suspended: { label: 'Paused', tone: 'warning', icon: 'Pause', help: 'Somebody suspended this agent' },
  quarantined: { label: 'Failing', tone: 'danger', icon: 'TriangleAlert', help: 'It kept failing, so Gas City stopped restarting it' },
  unknown: { label: 'Unknown', tone: 'neutral', icon: 'CircleHelp', help: 'BeadSpec could not read its state' },
}
