import type { TrackerKind } from '../../../bindings'
import type { HelpCommand, HelpSource } from '../../help/types'
import type { GuidePlace, VariantId } from './address'

export interface GuideField {
  /** The label in the form. */
  readonly label: string
  readonly example: string
  readonly where: string
}

export interface GuideProblem {
  /** The beginning of the message in BeadSpec+. */
  readonly message: string
  /** The status in the technical details, if there is one. */
  readonly status?: string
  /** Each cause with its fix. */
  readonly causes: readonly string[]
}

export interface GuideVariable {
  readonly name: string
  /** Null for the token, which must not be part of a command. */
  readonly value: string | null
}

export interface GuideVariant {
  readonly id: VariantId
  readonly name: string
  /** How to recognise it. */
  readonly hint: string
  readonly exampleAddress: string
  readonly needs: readonly string[]
  readonly token: {
    readonly name: string
    readonly steps: readonly string[]
    readonly rights: string
    readonly expires: string
    /** The page where it is created. `web` has no slash at the end. */
    readonly page: (web: string, project: string) => string
    readonly pageLabel: string
  }
  readonly fields: readonly GuideField[]
  readonly problems: readonly GuideProblem[]
  /** Copying with bd. The place has an example for everything that is not known yet. */
  readonly copy: (place: GuidePlace) => {
    readonly rights: string
    readonly variables: readonly GuideVariable[]
    readonly commands: readonly HelpCommand[]
    readonly cautions: readonly string[]
  }
  readonly sources: readonly HelpSource[]
}

export interface TrackerGuide {
  readonly kind: TrackerKind
  readonly name: string
  /** Null if there is only one. */
  readonly question: string | null
  readonly variants: readonly GuideVariant[]
  /** What BeadSpec+ compares, and what it leaves out. */
  readonly compared: readonly string[]
}
