import type { GitnexusRisk } from '../bindings'

/** Warning is amber, which means only this: a person must act, or something is stuck. */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export type StatusGlyphName =
  | 'Circle'
  | 'CircleDashed'
  | 'CircleDot'
  | 'CircleCheck'
  | 'CircleSlash'
  | 'CirclePause'
  | 'CircleAlert'
  | 'CircleX'
  | 'CircleHelp'

export interface PaletteClassSet {
  bg: string
  text: string
  border: string
  dot: string
}

export interface ToneClasses extends PaletteClassSet {
  glyph: string
}

export interface StatusSpec {
  tone: Tone
  glyph: StatusGlyphName
  label: string
  classes: ToneClasses
}

export const TONE_CLASSES: Record<Tone, ToneClasses> = {
  neutral: {
    bg: 'bg-(--color-surface-hi)',
    text: 'text-(--color-fg-muted)',
    border: 'border-(--color-border)',
    dot: 'bg-(--color-fg-subtle)',
    glyph: 'text-(--color-fg-subtle)',
  },
  info: {
    bg: 'bg-(--color-info-subtle)',
    text: 'text-(--color-info-fg)',
    border: 'border-(--color-info)/40',
    dot: 'bg-(--color-info)',
    glyph: 'text-(--color-info)',
  },
  success: {
    bg: 'bg-(--color-success-subtle)',
    text: 'text-(--color-success-fg)',
    border: 'border-(--color-success)/40',
    dot: 'bg-(--color-success)',
    glyph: 'text-(--color-success)',
  },
  warning: {
    bg: 'bg-(--color-warning-subtle)',
    text: 'text-(--color-warning-fg)',
    border: 'border-(--color-warning)/40',
    dot: 'bg-(--color-warning)',
    glyph: 'text-(--color-warning)',
  },
  danger: {
    bg: 'bg-(--color-danger-subtle)',
    text: 'text-(--color-danger-fg)',
    border: 'border-(--color-danger)/40',
    dot: 'bg-(--color-danger)',
    glyph: 'text-(--color-danger)',
  },
}

interface RawStatusDef {
  tone: Tone
  glyph: StatusGlyphName
  label: string
}

const STATUS_TABLE: Record<string, RawStatusDef> = {
  // Issues
  open:         { tone: 'neutral', glyph: 'Circle',       label: 'Open' },
  deferred:     { tone: 'neutral', glyph: 'CircleDashed', label: 'Deferred' },
  in_progress:  { tone: 'info',    glyph: 'CircleDot',    label: 'In progress' },
  blocked:      { tone: 'warning', glyph: 'CircleSlash',  label: 'Blocked' },
  paused:       { tone: 'neutral', glyph: 'CirclePause',  label: 'Paused' },
  closed:       { tone: 'success', glyph: 'CircleCheck',  label: 'Closed' },
  done:         { tone: 'success', glyph: 'CircleCheck',  label: 'Done' },
  // OpenSpec
  draft:        { tone: 'neutral', glyph: 'CircleDashed', label: 'Draft' },
  archived:     { tone: 'neutral', glyph: 'CircleDashed', label: 'Archived' },
  not_reviewed: { tone: 'neutral', glyph: 'Circle',       label: 'Not reviewed' },
  complete:     { tone: 'success', glyph: 'CircleCheck',  label: 'Complete' },
  accepted:     { tone: 'success', glyph: 'CircleCheck',  label: 'Accepted' },
  // Gas City agents / runs
  idle:         { tone: 'neutral', glyph: 'Circle',       label: 'Idle' },
  stopped:      { tone: 'neutral', glyph: 'CircleDashed', label: 'Stopped' },
  working:      { tone: 'info',    glyph: 'CircleDot',    label: 'Working' },
  active:       { tone: 'info',    glyph: 'CircleDot',    label: 'Active' },
  running:      { tone: 'info',    glyph: 'CircleDot',    label: 'Running' },
  live:         { tone: 'info',    glyph: 'CircleDot',    label: 'Live' },
  succeeded:    { tone: 'success', glyph: 'CircleCheck',  label: 'Succeeded' },
  waiting:      { tone: 'neutral', glyph: 'CircleDashed', label: 'Waiting' },
  stalled:      { tone: 'warning', glyph: 'CircleAlert',  label: 'Stalled' },
  crashed:      { tone: 'danger',  glyph: 'CircleX',      label: 'Crashed' },
  failed:       { tone: 'danger',  glyph: 'CircleX',      label: 'Failed' },
  // Checks / validation
  not_run:      { tone: 'neutral', glyph: 'CircleDashed', label: 'Not run' },
  passed:       { tone: 'success', glyph: 'CircleCheck',  label: 'Passed' },
  warning:      { tone: 'warning', glyph: 'CircleAlert',  label: 'Warning' },
  stale:        { tone: 'warning', glyph: 'CircleAlert',  label: 'Stale' },
  error:        { tone: 'danger',  glyph: 'CircleX',      label: 'Error' },
}

function formatUnknownStatus(raw: string): string {
  const words = raw.trim().replace(/[_-]+/g, ' ')
  if (!words) return 'Unknown'
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase()
}

export function resolveStatus(status: string): StatusSpec {
  const key = status.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const def = STATUS_TABLE[key]
  if (def) {
    return { ...def, classes: TONE_CLASSES[def.tone] }
  }
  return {
    tone: 'neutral',
    glyph: 'CircleHelp',
    label: formatUnknownStatus(status),
    classes: TONE_CLASSES.neutral,
  }
}

export function toneOf(status: string): Tone {
  return resolveStatus(status).tone
}

export const STATUS_PALETTE: Record<string, PaletteClassSet> = {
  open:        TONE_CLASSES.neutral,
  deferred:    TONE_CLASSES.neutral,
  draft:       TONE_CLASSES.neutral,
  archived:    TONE_CLASSES.neutral,
  in_progress: TONE_CLASSES.info,
  running:     TONE_CLASSES.info,
  working:     TONE_CLASSES.info,
  blocked:     TONE_CLASSES.warning,
  paused:      TONE_CLASSES.neutral,
  waiting:     TONE_CLASSES.neutral,
  closed:      TONE_CLASSES.success,
  done:        TONE_CLASSES.success,
  complete:    TONE_CLASSES.success,
  failed:      TONE_CLASSES.danger,
  error:       TONE_CLASSES.danger,
}

export const PRIORITY_DOT: Record<string, string> = {
  '0': 'bg-(--color-danger)',
  '1': 'bg-(--color-fg)',
  '2': 'bg-(--color-fg-muted)',
  '3': 'bg-(--color-fg-subtle)',
  '4': 'bg-(--color-border-strong)',
}

/** Important, but nothing is wrong and nobody has to act: strong text instead of a colour. */
const STRONG: PaletteClassSet = {
  bg: 'bg-(--color-surface-hi)',
  text: 'text-(--color-fg)',
  border: 'border-(--color-border)',
  dot: 'bg-(--color-fg)',
}

export const PRIORITY_PALETTE: Record<string, PaletteClassSet> = {
  critical: TONE_CLASSES.danger,
  high:     STRONG,
  medium:   TONE_CLASSES.neutral,
  low:      TONE_CLASSES.neutral,
  p0:       TONE_CLASSES.danger,
  p1:       STRONG,
  p2:       TONE_CLASSES.neutral,
  p3:       TONE_CLASSES.neutral,
  p4:       TONE_CLASSES.neutral,
  '0':      TONE_CLASSES.danger,
  '1':      STRONG,
  '2':      TONE_CLASSES.neutral,
  '3':      TONE_CLASSES.neutral,
  '4':      TONE_CLASSES.neutral,
}

export const RISK_PALETTE = {
  critical: TONE_CLASSES.danger,
  high:     TONE_CLASSES.danger,
  medium:   STRONG,
  low:      {
    bg: 'bg-(--color-surface-hi)',
    text: 'text-(--color-fg)',
    border: 'border-(--color-border)',
    dot: 'bg-(--color-success)',
  },
  unknown:  TONE_CLASSES.neutral,
} satisfies Record<GitnexusRisk, PaletteClassSet>

export const OUTCOME_PALETTE: Record<string, PaletteClassSet> = {
  complete: TONE_CLASSES.success,
  done:     TONE_CLASSES.success,
  success:  TONE_CLASSES.success,
  pass:     TONE_CLASSES.success,
  paused:   TONE_CLASSES.neutral,
  blocked:  TONE_CLASSES.warning,
  failed:   TONE_CLASSES.danger,
  error:    TONE_CLASSES.danger,
  unknown:  TONE_CLASSES.neutral,
}

export function outcomeChipClass(outcome?: string) {
  const palette = OUTCOME_PALETTE[outcome ?? 'unknown'] ?? OUTCOME_PALETTE.unknown
  return `${palette.bg} ${palette.text} ${palette.border}`
}

export const LABEL_CHIP_PALETTE: PaletteClassSet = {
  bg: 'bg-(--color-surface-hi)',
  text: 'text-(--color-fg-muted)',
  border: 'border-(--color-border)',
  dot: 'bg-(--color-fg-subtle)',
}

export const ACTIVE_FILTER_PALETTE: PaletteClassSet = {
  bg: 'bg-(--color-accent-subtle)',
  text: 'text-(--color-accent-text)',
  border: 'border-(--color-accent-border)',
  dot: 'bg-(--color-accent)',
}

export const LABEL_CHIP_CLASS = `${LABEL_CHIP_PALETTE.bg} ${LABEL_CHIP_PALETTE.text} border ${LABEL_CHIP_PALETTE.border}`
export const ACTIVE_FILTER_CLASS = `${ACTIVE_FILTER_PALETTE.bg} ${ACTIVE_FILTER_PALETTE.text} border ${ACTIVE_FILTER_PALETTE.border}`
