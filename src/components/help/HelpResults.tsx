import { wordingFor, type HelpAudience } from '../../lib/help'
import type { HelpHit, HelpSearch } from '../../lib/help/search'
import { SHORTCUTS, shortcutLabel } from '../../lib/shortcuts'
import { goTo, type HelpPage } from '../../stores/help'
import { PlainButton } from '../gas-city/shared/PlainButton'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { useHelpModules } from './useHelp'

export function pageOfHit(hit: HelpHit): HelpPage {
  switch (hit.kind) {
    case 'topic': return { kind: 'topic', id: hit.topic.id }
    case 'term': return { kind: 'words', term: hit.term.id }
    case 'shortcut': return { kind: 'shortcuts', shortcut: hit.id }
  }
}

const KINDS = { explain: 'Explanation', task: 'How to', error: 'Problem' } as const

export function HelpResults({ query, search, audience }: { query: string; search: HelpSearch; audience: HelpAudience }) {
  if (search.hits.length === 0) {
    return (
      <div className="space-y-3 text-sm text-(--color-fg-muted)">
        <p className="[overflow-wrap:anywhere]">Nothing matches “{query}”. Try one word, or look through all topics.</p>
        <Button onClick={() => goTo({ kind: 'home' })}>Show all topics</Button>
      </div>
    )
  }
  return (
    <>
      {!search.exact && <p className="mb-2 text-sm text-(--color-fg-muted)">Nothing matches every word. These come closest.</p>}
      <ul className="-mx-2">
        {search.hits.map(hit => (
          <li key={keyOf(hit)}>
            <PlainButton
              data-hit={hit.kind}
              onClick={() => goTo(pageOfHit(hit))}
              className="block w-full rounded-md px-2 py-2 text-sm whitespace-normal hover:bg-(--color-surface-hi)"
            >
              <HitText hit={hit} audience={audience} />
            </PlainButton>
          </li>
        ))}
      </ul>
    </>
  )
}

const keyOf = (hit: HelpHit) => hit.kind === 'topic' ? hit.topic.id : hit.kind === 'term' ? `term:${hit.product.id}:${hit.term.id}` : `key:${hit.id}`

function HitText({ hit, audience }: { hit: HelpHit; audience: HelpAudience }) {
  const { isOn } = useHelpModules()
  if (hit.kind === 'shortcut') {
    return (
      <span className="flex items-center justify-between gap-3">
        {SHORTCUTS[hit.id].description}
        <Kbd>{shortcutLabel(hit.id)}</Kbd>
      </span>
    )
  }
  const { product } = hit
  return (
    <>
      <span className="block text-(--color-fg)">{hit.kind === 'topic' ? hit.topic.title : hit.term.term}</span>{' '}
      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-(--color-fg-muted)">
        {hit.kind === 'topic'
          ? <span>{product.name} · {KINDS[hit.topic.kind]}</span>
          : <span className="line-clamp-2">{wordingFor(hit.term.meaning, audience)}</span>}
        {!isOn(product.module) && <Badge variant="muted">Switched off</Badge>}
      </span>
    </>
  )
}
