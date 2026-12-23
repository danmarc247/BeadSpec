import { useEffect, useMemo, useRef } from 'react'
import { findTopic, type TopicId } from '../../lib/help'
import { searchHelp } from '../../lib/help/search'
import { closeHelp, goBack, goTo, setHelpQuery, stepOutOfHelp, topicPage, useHelpStore, type HelpPage } from '../../stores/help'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { HomePage, TopicPage, WordsPage } from './HelpPages'
import { HelpResults, pageOfHit } from './HelpResults'
import { HELP_SHEET_ID } from './helpSheetId'
import { ShortcutList } from './ShortcutList'
import { useHelpAudience } from './useHelp'

/** Help next to the work, with a way to the topic of the view if there is one. It is no dialog: the rest of the app stays in reach. */
export function HelpSheet({ viewTopic }: { viewTopic?: TopicId }) {
  const { page: requested, query, back, moves } = useHelpStore()
  const audience = useHelpAudience()
  const sheet = useRef<HTMLElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const field = useRef<HTMLInputElement>(null)

  const entry = requested.kind === 'topic' ? findTopic(requested.id, audience) : undefined
  // A topic can disappear while it is open, when the reader switches to the project manager role.
  const page: HelpPage = requested.kind === 'topic' && !entry ? { kind: 'home' } : requested
  const searching = query.trim() !== ''
  const search = useMemo(() => searchHelp(query, audience), [query, audience])
  const title = searching ? 'Search results' : entry?.topic.title ?? { home: 'All topics', words: 'Words', shortcuts: 'Keyboard shortcuts', topic: '' }[page.kind]

  // Focus follows the reader's moves, and never their typing.
  useEffect(() => {
    if (useHelpStore.getState().query) { field.current?.focus(); return }
    const target = scroller.current?.querySelector<HTMLElement>('[data-help-target]')
    if (scroller.current) scroller.current.scrollTop = 0
    target?.scrollIntoView({ block: 'center' })
    ;(target ?? heading.current)?.focus({ preventScroll: true })
  }, [moves])

  // Heard here, before the shortcuts on the document: Escape must not also clear the issue list.
  useEffect(() => {
    const element = sheet.current
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      stepOutOfHelp(event.target)
    }
    element?.addEventListener('keydown', onKeyDown)
    return () => element?.removeEventListener('keydown', onKeyDown)
  }, [])

  const onView = !searching && page.kind === 'topic' && page.id === viewTopic
  const viewTitle = viewTopic && findTopic(viewTopic, audience)?.topic.title

  return (
    <aside
      ref={sheet}
      id={HELP_SHEET_ID}
      aria-label="Help"
      data-tour="help"
      className="absolute inset-y-0 right-0 z-40 flex w-96 max-w-full flex-col border-l border-(--color-border) bg-(--color-surface) @wide:static @wide:shrink-0"
    >
      <div className="shrink-0 space-y-2 border-b border-(--color-border) px-4 py-3">
        <div className="flex items-center gap-1">
          {back.length > 0 && (
            <IconButton size="sm" label="Back" onClick={goBack} className="-ml-1"><Icon name="ArrowLeft" /></IconButton>
          )}
          <span className="flex-1 text-sm font-semibold">Help</span>
          {(page.kind !== 'home' || searching) && (
            <Button size="sm" variant="ghost" onClick={() => goTo({ kind: 'home' })}>All topics</Button>
          )}
          <IconButton size="sm" label="Close help" onClick={closeHelp} className="-mr-1"><Icon name="X" /></IconButton>
        </div>
        <form
          role="search"
          className="relative"
          onSubmit={event => {
            event.preventDefault()
            if (search.hits.length > 0) goTo(pageOfHit(search.hits[0]))
          }}
        >
          <Icon name="Search" size="sm" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-(--color-fg-subtle)" />
          <input
            ref={field}
            type="search"
            aria-label="Search the help"
            placeholder="Search, or paste an error message"
            value={query}
            onChange={event => setHelpQuery(event.target.value)}
            className="h-8 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) pl-8 pr-2 text-sm text-(--color-fg) placeholder:text-(--color-fg-muted)"
          />
        </form>
        <p role="status" className="sr-only">
          {searching && (search.hits.length === 0 ? 'No results' : search.hits.length === 1 ? '1 result' : `${search.hits.length} results`)}
        </p>
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <h2 ref={heading} tabIndex={-1} className="mb-3 text-lg font-semibold text-balance outline-none">{title}</h2>
        {searching ? <HelpResults query={query.trim()} search={search} audience={audience} />
          : entry ? <TopicPage entry={entry} audience={audience} />
          : page.kind === 'words' ? <WordsPage key={moves} term={page.term} audience={audience} />
          : page.kind === 'shortcuts' ? <ShortcutList highlight={page.shortcut} />
          : <HomePage audience={audience} viewTopic={viewTopic} />}
      </div>

      {!onView && viewTopic && viewTitle && (
        <div className="shrink-0 border-t border-(--color-border) px-2 py-1.5">
          <Button variant="ghost" className="w-full justify-start" leadingIcon={<Icon name="CircleHelp" size="sm" />} onClick={() => goTo(topicPage(viewTopic))}>
            <span className="truncate">Help for this view: {viewTitle}</span>
          </Button>
        </div>
      )}
    </aside>
  )
}
