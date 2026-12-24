import type { BeadLink } from '../../../bindings'
import type { CliDraft } from '../../cli/form'

export interface ConvoyDraft {
  title: string
  issues: { id: string; title: string }[]
  target: string
  merge: '' | 'direct' | 'mr' | 'local'
  owner: string
  notify: string
  owned: boolean
}

export const NEW_CONVOY: ConvoyDraft = { title: '', issues: [], target: '', merge: '', owner: '', notify: '', owned: false }

/** The values of `gc convoy create`. */
export function convoyPreset({ title, issues, target, merge, owner, notify, owned }: ConvoyDraft): CliDraft {
  return {
    args: { name: title.trim(), 'issue-ids': issues.map(({ id }) => id).join('\n') },
    flags: { target: target.trim(), merge, owner: owner.trim(), notify: notify.trim(), owned: owned ? 'true' : '' },
  }
}

/** Slinging names a convoy after its bead, as in "sling-al-ss7" or "input convoy for al-ss7". */
export function convoyTitle({ id, title }: Pick<BeadLink, 'id' | 'title'>): string {
  const slung = /^(?:sling-|input convoy for )(\S+)$/.exec(title ?? '')?.[1]
  return slung ? `Work on ${slung}` : title ?? id
}
