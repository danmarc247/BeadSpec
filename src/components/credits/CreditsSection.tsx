import { useMemo, useState } from 'react'
import { openUrl } from '@tauri-apps/plugin-opener'
import rawManifest from '../../lib/credits/generated.json'
import type { CreditAuthor, CreditCategory, CreditLibrary, CreditTool, CreditsManifest } from '../../lib/credits/types'
import { Badge, type BadgeVariant } from '../ui/Badge'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { useToast } from '../../stores/toasts'

const manifest = rawManifest as CreditsManifest

const NOTICES_URL = `${manifest.app.repository}/blob/main/${manifest.app.noticesPath}`
const LICENCES_DOC_URL = `${manifest.app.repository}/blob/main/docs/developers/licences.md`

function matchesQuery(query: string, fields: ReadonlyArray<string | undefined>): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const haystack = fields.filter(Boolean).join(' ').toLowerCase()
  return words.every(word => haystack.includes(word))
}

function libraryBadgeVariant(license: string): BadgeVariant {
  if (license.includes('MPL-2.0') || license.includes('OFL-1.1')) return 'info'
  return 'muted'
}

function toolBadgeVariant(tool: CreditTool): BadgeVariant {
  return tool.noncommercialOrClosed ? 'warning' : 'muted'
}

function SourceLink({ url, label, subject }: { url: string; label?: string; subject: string }) {
  const { toast } = useToast()
  return (
    <a
      href={url}
      className="inline-flex min-h-6 items-center gap-1 text-xs text-(--color-accent-text) underline decoration-(--color-accent-border) underline-offset-4 hover:decoration-current"
      onClick={event => {
        event.preventDefault()
        openUrl(url).catch(() => toast('Could not open the browser'))
      }}
    >
      <span>{label ?? 'Source'}</span>
      {!label && <span className="sr-only"> for {subject}</span>}
      <Icon name="ExternalLink" size="sm" className="shrink-0" />
    </a>
  )
}

function SectionCard({
  title,
  count,
  description,
  children,
  footer,
}: {
  title: string
  count: number
  description?: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <section aria-label={title} className="min-w-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-medium text-(--color-fg)">
          {title}
          <span className="ml-2 text-xs font-normal text-(--color-fg-subtle) tabular-nums">({count})</span>
        </h4>
      </div>
      {description && <p className="mb-2 text-xs text-(--color-fg-muted)">{description}</p>}
      <div className="divide-y divide-(--color-border) rounded-lg border border-transparent bg-(--color-surface) px-4 shadow-(--shadow-panel)">
        {children}
      </div>
      {footer && <div className="mt-2">{footer}</div>}
    </section>
  )
}

function AuthorRow({ author }: { author: CreditAuthor }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 font-medium break-words text-sm text-(--color-fg)">{author.name}</span>
        <Badge variant="muted" className="max-w-full whitespace-normal break-words text-left">
          {author.license}
        </Badge>
      </div>
      <p className="text-xs break-words text-(--color-fg-muted)">{author.role}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-(--color-fg-subtle)">
        <span>{author.copyright}</span>
        <SourceLink url={author.url} subject={author.name} />
      </div>
    </div>
  )
}

function ToolRow({ tool }: { tool: CreditTool }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-medium break-words text-sm text-(--color-fg)">{tool.name}</span>
          <span className="text-xs break-words text-(--color-fg-subtle)">by {tool.author}</span>
        </div>
        <Badge variant={toolBadgeVariant(tool)} className="max-w-full whitespace-normal break-words text-left">
          {tool.license}
        </Badge>
      </div>
      <p className="text-xs break-words text-(--color-fg-muted)">{tool.role}</p>
      {tool.note && <p className="text-xs break-words text-(--color-fg-subtle)">{tool.note}</p>}
      <div>
        <SourceLink url={tool.url} subject={tool.name} />
      </div>
    </div>
  )
}

function LibraryRow({ entry }: { entry: CreditLibrary }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-medium break-all text-sm text-(--color-fg)">{entry.name}</span>
          <span className="font-mono text-xs text-(--color-fg-subtle) tabular-nums">{entry.version}</span>
        </div>
        <Badge
          variant={libraryBadgeVariant(entry.license)}
          className="max-w-full whitespace-normal break-words text-left"
        >
          {entry.license}
        </Badge>
      </div>
      {entry.note && <p className="text-xs break-words text-(--color-fg-muted)">{entry.note}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-(--color-fg-subtle)">
        {entry.author && <span className="min-w-0 break-words">{entry.author}</span>}
        <SourceLink url={entry.url} subject={`${entry.name} ${entry.version}`} />
      </div>
    </div>
  )
}

export function CreditsSection() {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CreditCategory>('all')
  const [showAllFrontend, setShowAllFrontend] = useState(false)
  const [showAllRust, setShowAllRust] = useState(false)

  const trimmed = query.trim()
  const searching = trimmed.length > 0

  const filtered = useMemo(() => {
    const authors = manifest.authors.filter(item =>
      matchesQuery(trimmed, [item.name, item.role, item.copyright, item.license]),
    )
    const tools = manifest.tools.filter(item =>
      matchesQuery(trimmed, [item.name, item.author, item.role, item.license, item.note]),
    )
    const frontend = manifest.frontend.filter(item =>
      matchesQuery(trimmed, [item.name, item.version, item.license, item.author, item.note]),
    )
    const rust = manifest.rust.filter(item =>
      matchesQuery(trimmed, [item.name, item.version, item.license, item.author, item.note]),
    )
    return { authors, tools, frontend, rust }
  }, [trimmed])

  const counts = {
    all: filtered.authors.length + filtered.tools.length + filtered.frontend.length + filtered.rust.length,
    authors: filtered.authors.length,
    tools: filtered.tools.length,
    frontend: filtered.frontend.length,
    rust: filtered.rust.length,
  }

  const showAuthors = (category === 'all' || category === 'authors') && filtered.authors.length > 0
  const showTools = (category === 'all' || category === 'tools') && filtered.tools.length > 0
  const showFrontend = (category === 'all' || category === 'frontend') && filtered.frontend.length > 0
  const showRust = (category === 'all' || category === 'rust') && filtered.rust.length > 0
  const hasVisibleResults = showAuthors || showTools || showFrontend || showRust

  const visibleFrontend =
    searching || showAllFrontend
      ? filtered.frontend
      : filtered.frontend.filter(item => item.direct)

  const visibleRust =
    searching || showAllRust
      ? filtered.rust
      : filtered.rust.filter(item => item.direct || item.license.includes('MPL-2.0'))

  const categories: ReadonlyArray<{ id: CreditCategory; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'authors', label: 'Authors', count: counts.authors },
    { id: 'tools', label: 'Tools', count: counts.tools },
    { id: 'frontend', label: 'Frontend', count: counts.frontend },
    { id: 'rust', label: 'Rust', count: counts.rust },
  ]

  const activeCount = counts[category]

  return (
    <div data-testid="credits-section" className="flex min-w-0 flex-col gap-6">
      <section
        aria-label="About BeadSpec+"
        className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-transparent bg-(--color-surface) p-4 shadow-(--shadow-panel)"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-medium text-(--color-fg)">
            {manifest.app.name} {manifest.app.version}
          </h4>
          <Badge variant="muted">{manifest.app.license}</Badge>
        </div>
        <p className="text-xs text-(--color-fg-muted)">
          BeadSpec+ is dual-licensed under MIT and Apache-2.0. It is based on BeadSpec by Dean Hart, whose copyright
          notice and licence are kept.
        </p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <SourceLink url={manifest.app.repository} label="BeadSpec+ repository" subject="BeadSpec+" />
          <SourceLink url={manifest.app.originalRepository} label="Original BeadSpec" subject="BeadSpec" />
          <SourceLink url={LICENCES_DOC_URL} label="Licence notes" subject="Licence notes" />
          <SourceLink url={NOTICES_URL} label="THIRD-PARTY-NOTICES" subject="THIRD-PARTY-NOTICES" />
        </div>
      </section>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-56">
            <TextInput
              type="search"
              aria-label="Search credits"
              placeholder="Search authors, libraries, tools or licences"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
          {searching && (
            <Button variant="ghost" size="md" onClick={() => setQuery('')}>
              Clear
            </Button>
          )}
        </div>

        <div role="group" aria-label="Filter credits by category" className="flex flex-wrap gap-1.5">
          {categories.map(item => (
            <Button
              key={item.id}
              variant="secondary"
              size="sm"
              aria-pressed={category === item.id}
              onClick={() => setCategory(item.id)}
            >
              <span>{item.label}</span>
              <span
                className={
                  category === item.id
                    ? 'text-xs text-(--color-fg) tabular-nums'
                    : 'text-xs text-(--color-fg-muted) tabular-nums'
                }
              >
                {item.count}
              </span>
            </Button>
          ))}
        </div>

        <p role="status" className={searching ? 'text-xs text-(--color-fg-muted)' : 'sr-only'}>
          {activeCount === 0
            ? 'No matching entries'
            : activeCount === 1
              ? '1 matching entry'
              : `${activeCount} matching entries`}
        </p>
      </div>

      {!hasVisibleResults && (
        <EmptyState
          icon={<Icon name="SearchX" size="md" />}
          title="No matching entries"
          description={trimmed ? `No author, library or tool matches “${trimmed}”.` : 'No entries in this category.'}
          action={
            searching ? (
              <Button variant="secondary" size="sm" onClick={() => setQuery('')}>
                Clear search
              </Button>
            ) : undefined
          }
        />
      )}

      {showAuthors && (
        <SectionCard title="Authors" count={filtered.authors.length}>
          {filtered.authors.map(author => (
            <AuthorRow key={author.name} author={author} />
          ))}
        </SectionCard>
      )}

      {showTools && (
        <SectionCard
          title="External tools"
          count={filtered.tools.length}
          description="Started as separate processes. None of their code is linked into BeadSpec+."
        >
          {filtered.tools.map(tool => (
            <ToolRow key={tool.name} tool={tool} />
          ))}
        </SectionCard>
      )}

      {showFrontend && (
        <SectionCard
          title="Frontend libraries"
          count={filtered.frontend.length}
          description={
            searching || showAllFrontend
              ? `Showing all ${visibleFrontend.length} matching npm packages.`
              : `Showing ${visibleFrontend.length} direct dependencies of ${filtered.frontend.length} npm packages bundled into the interface.`
          }
          footer={
            !searching && filtered.frontend.length > visibleFrontend.length ? (
              <Button variant="secondary" size="sm" onClick={() => setShowAllFrontend(true)}>
                Show all {filtered.frontend.length} frontend libraries
              </Button>
            ) : !searching && showAllFrontend ? (
              <Button variant="ghost" size="sm" onClick={() => setShowAllFrontend(false)}>
                Show direct frontend libraries only
              </Button>
            ) : undefined
          }
        >
          {visibleFrontend.map(entry => (
            <LibraryRow key={`${entry.name}@${entry.version}`} entry={entry} />
          ))}
        </SectionCard>
      )}

      {showRust && (
        <SectionCard
          title="Rust crates"
          count={filtered.rust.length}
          description={
            searching || showAllRust
              ? `Showing all ${visibleRust.length} matching Rust crates.`
              : `Showing ${visibleRust.length} direct and MPL-2.0 crates of ${filtered.rust.length} crates linked into the Linux, Windows and macOS builds.`
          }
          footer={
            !searching && filtered.rust.length > visibleRust.length ? (
              <Button variant="secondary" size="sm" onClick={() => setShowAllRust(true)}>
                Show all {filtered.rust.length} Rust crates
              </Button>
            ) : !searching && showAllRust ? (
              <Button variant="ghost" size="sm" onClick={() => setShowAllRust(false)}>
                Show direct and MPL-2.0 Rust crates only
              </Button>
            ) : undefined
          }
        >
          {visibleRust.map(entry => (
            <LibraryRow key={`${entry.name}@${entry.version}`} entry={entry} />
          ))}
        </SectionCard>
      )}
    </div>
  )
}

export default CreditsSection
