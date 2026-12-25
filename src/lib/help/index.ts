import { BEADS_HELP } from './content/beads'
import { BEADSPEC_HELP } from './content/beadspec'
import { GAS_CITY_HELP } from './content/gasCity'
import { GITNEXUS_HELP } from './content/gitnexus'
import { OPENSPEC_HELP } from './content/openspec'
import type { HelpAudience, HelpTerm, HelpTopic, ProductHelp } from './types'

export * from './types'
export * from './meta'

const PRODUCTS = [BEADSPEC_HELP, BEADS_HELP, OPENSPEC_HELP, GAS_CITY_HELP, GITNEXUS_HELP] as const

type ContentTopicId = (typeof PRODUCTS)[number]['topics'][number]['id']
// Compile-time check that meta.ts and content/* stay in lockstep on TopicId.
type AssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never
const _checkTopicIds: AssertEqual<import('./meta').TopicId, ContentTopicId> = true
void _checkTopicIds

export interface TopicEntry { readonly topic: HelpTopic; readonly product: ProductHelp }
export interface TermEntry { readonly term: HelpTerm; readonly product: ProductHelp }

export const HELP_PRODUCTS: readonly ProductHelp[] = PRODUCTS

const TOPICS: ReadonlyMap<string, TopicEntry> = new Map(
  HELP_PRODUCTS.flatMap(product => product.topics.map(topic => [topic.id, { topic, product }] as const)),
)

/** What this reader may see. Managers get nothing about code. */
export function productsFor(audience: HelpAudience): readonly ProductHelp[] {
  return audience === 'manager' ? HELP_PRODUCTS.filter(product => !product.developerOnly) : HELP_PRODUCTS
}

/** The topic, or undefined when it does not exist for this reader. */
export function findTopic(id: string, audience: HelpAudience): TopicEntry | undefined {
  const entry = TOPICS.get(id)
  return entry && !(audience === 'manager' && entry.product.developerOnly) ? entry : undefined
}

export function termsFor(audience: HelpAudience): readonly TermEntry[] {
  return productsFor(audience).flatMap(product => product.terms.map(term => ({ term, product })))
}
