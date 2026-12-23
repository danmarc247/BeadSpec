import type { TrackerKind } from '../../../bindings'
import { variantOf, webAddress, type GuidePlace } from './address'
import type { GuideVariant } from './types'

export { variantOf, webAddress, type GuidePlace, type VariantId } from './address'
export { COPY_INTRO, COPY_VARIABLES, copyTokenText, enterToken } from './copying'
export { COMPARED, GUIDES, guideVariant } from './guides'
export { GUIDE_CHECKED, NETWORK, SYSTEMS, TEST_STEPS, TOKEN_KEPT, type SystemId } from './shared'
export type { GuideField, GuideProblem, GuideVariable, GuideVariant, TrackerGuide } from './types'

/** Only what cannot do anything else in a command that people copy into a terminal. */
const isPlain = (text: string) => /^[\w.:/@+-]+$/.test(text)

const exampleOf = (variant: GuideVariant, label: RegExp) => variant.fields.find(field => label.test(field.label))?.example ?? ''

/** The place with examples for everything that is missing, or that does not belong in a command. */
export function completePlace(kind: TrackerKind, variant: GuideVariant, place: GuidePlace): GuidePlace {
  const web = variantOf(kind, place) === variant.id ? webAddress(kind, place.address) : ''
  const known = (text: string, example: string) => (text && isPlain(text) ? text : example)
  return {
    address: known(web, variant.exampleAddress),
    project: known(place.project.trim(), exampleOf(variant, /^(Project|Team)/)),
    account: known(place.account.trim(), exampleOf(variant, /^Email/)),
  }
}

/** The page where the token is created. Null as long as the address of an own server is missing. */
export function tokenPage(kind: TrackerKind, variant: GuideVariant, { address, project }: GuidePlace): string | null {
  const web = variant.id === 'cloud' && kind !== 'jira' ? variant.exampleAddress : webAddress(kind, address)
  if (!web && !(kind === 'jira' && variant.id === 'cloud')) return null
  return variant.token.page(web, project.trim())
}
