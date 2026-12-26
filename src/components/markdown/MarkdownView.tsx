import { memo, useContext, useMemo, useRef, type ComponentProps, type MouseEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useVirtualizer } from '@tanstack/react-virtual'
import { openUrl } from '@tauri-apps/plugin-opener'
import Markdown, { defaultUrlTransform, type Components, type ExtraProps, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Processor } from 'unified'
import type { SymbolHit, Task } from '../../bindings'
import { useOpenTask } from '../../hooks/useOpenTask'
import { commands, unwrap } from '../../ipc'
import { useGitViews } from '../../stores/moduleSettings'
import { cn } from '../../lib/cn'
import { errorMessage } from '../../lib/errorMessage'
import { Icon } from '../ui/Icon'
import { useToast } from '../../stores/toasts'
import { InlineAction } from './InlineAction'
import { splitLargeChecklist, type ChecklistItem } from './largeChecklist'
import { InsideLinkContext, IssueIndex, MarkdownContext } from './markdownContext'
import { extractCandidateSymbols, rehypeReferences } from './references'
import { SymbolMention } from './SymbolMention'
import { issueListKey } from '../../lib/issueCache'

interface Props {
  /** Markdown source. It is shown read-only and is never rewritten. */
  source: string
  project: string | null
  onOpenImpact?: (symbol: string) => void
  className?: string
}

/**
 * Read-only markdown. Safe by construction: it builds React elements, never an HTML string,
 * and HTML in the source is shown as text.
 */
export function MarkdownView({ source, project, onOpenImpact, className }: Props) {
  const symbols = useSymbols(source, project)
  const issues = useIssueIndex(project)
  const context = useMemo(() => ({ symbols, issues, onOpenImpact }), [symbols, issues, onOpenImpact])
  const chunks = useMemo(() => splitLargeChecklist(source), [source])
  return (
    <MarkdownContext.Provider value={context}>
      <div className={cn('markdown', className)}>
        {chunks ? (
          chunks.map((chunk, index) =>
            chunk.kind === 'markdown' ? (
              <MarkdownBody key={`md-${index}`} source={chunk.text} />
            ) : (
              <VirtualChecklist key={`cl-${index}`} items={chunk.items} />
            ),
          )
        ) : (
          <MarkdownBody source={source} />
        )}
      </div>
    </MarkdownContext.Provider>
  )
}

const VIRTUAL_CHECKLIST_MIN = 40

/** Virtualizes large checklists so 2,000+ item task lists mount in milliseconds instead of freezing. */
const VirtualChecklist = memo(function VirtualChecklist({ items }: { items: ChecklistItem[] }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const doneCount = useMemo(() => items.reduce((n, item) => n + (item.checked ? 1 : 0), 0), [items])
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 28,
    measureElement: el => el.getBoundingClientRect().height || 28,
    initialRect: { width: 600, height: 480 },
    observeElementRect: (instance, cb) => {
      const el = instance.scrollElement
      if (!el) return
      const report = () => {
        const rect = el.getBoundingClientRect()
        cb(rect.height > 0 ? { width: rect.width, height: rect.height } : { width: 600, height: 480 })
      }
      report()
      if (typeof ResizeObserver === 'undefined') return
      const observer = new ResizeObserver(report)
      observer.observe(el)
      return () => observer.disconnect()
    },
    overscan: 10,
  })

  if (items.length < VIRTUAL_CHECKLIST_MIN) {
    return (
      <ul className="contains-task-list">
        {items.map(item => (
          <li
            key={item.lineIndex}
            className="task-list-item flex items-start gap-2"
            style={item.indent > 0 ? { paddingLeft: `${item.indent * 1.25}rem` } : undefined}
          >
            <input type="checkbox" checked={item.checked} disabled readOnly aria-label={item.checked ? 'Done' : 'Not done'} className="mt-1 shrink-0" />
            <div className="min-w-0 flex-1 [&>p]:m-0"><MarkdownBody source={item.text} /></div>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="my-2 rounded-md border border-(--color-border) bg-(--color-bg)/40">
      <div className="flex items-center justify-between border-b border-(--color-border) px-3 py-1.5 text-2xs text-(--color-fg-muted) tabular-nums">
        <span>{items.length.toLocaleString()} checklist items</span>
        <span>{doneCount.toLocaleString()} done</span>
      </div>
      <div ref={scrollRef} className="max-h-[65vh] overflow-y-auto px-3 py-1.5">
        <ul className="contains-task-list relative m-0 list-none p-0" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map(row => {
            const item = items[row.index]
            return (
              <li
                key={item.lineIndex}
                data-index={row.index}
                ref={virtualizer.measureElement}
                className="task-list-item flex items-start gap-2 py-0.5"
                style={{
                  position: 'absolute',
                  top: row.start,
                  left: 0,
                  right: 0,
                  paddingLeft: item.indent > 0 ? `${item.indent * 1.25}rem` : undefined,
                }}
              >
                <input type="checkbox" checked={item.checked} disabled readOnly aria-label={item.checked ? 'Done' : 'Not done'} className="mt-1 shrink-0" />
                <div className="min-w-0 flex-1 [&>p]:m-0"><MarkdownBody source={item.text} /></div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
})

const NO_SYMBOLS: ReadonlyMap<string, SymbolHit> = new Map()

function useSymbols(source: string, project: string | null) {
  const gitViews = useGitViews()
  const names = useMemo(() => extractCandidateSymbols(source), [source])
  const { data } = useQuery({
    queryKey: ['symbol-hits', project, names],
    queryFn: async () => {
      const hits = await unwrap(commands.lookupSymbols(project!, names))
      return new Map(names.flatMap((name, i) => hits[i] ? [[name, hits[i]] as const] : []))
    },
    enabled: gitViews && !!project && names.length > 0,
    staleTime: 5 * 60_000,
    // GitNexus is optional. Without it the text is simply not annotated.
    retry: false,
  })
  return gitViews && data ? data : NO_SYMBOLS
}

function useIssueIndex(project: string | null) {
  const client = useQueryClient()
  const lists = client.getQueriesData<{ tasks: Task[] }>({ queryKey: issueListKey(project) })
    .flatMap(([, page]) => page ? [page.tasks] : [])
  const last = useRef<{ lists: Task[][]; index: IssueIndex }>(undefined)
  const same = last.current?.lists.length === lists.length && lists.every((list, i) => list === last.current?.lists[i])
  // Rebuild only when a list was fetched again, not on every render.
  if (!last.current || !same) last.current = { lists, index: new IssueIndex(lists) }
  return last.current.index
}

/** Turns off HTML parsing, so `<id>`, `Vec<String>` and `<!-- notes -->` stay visible as typed. */
function remarkLiteralHtml(this: Processor) {
  const data = this.data() as { micromarkExtensions?: object[] }
  data.micromarkExtensions = [...(data.micromarkExtensions ?? []), { disable: { null: ['htmlFlow', 'htmlText'] } }]
}

const EMBEDDED_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif);/i

const transformUrl: NonNullable<Options['urlTransform']> = (url, key) =>
  key === 'src' && EMBEDDED_IMAGE.test(url) ? url : defaultUrlTransform(url)

const REMARK_PLUGINS: Options['remarkPlugins'] = [remarkGfm, remarkLiteralHtml]
const REHYPE_PLUGINS: Options['rehypePlugins'] = [rehypeReferences]

const COMPONENTS: Components = { a: Link, img: Image, input: Checkbox, pre: Pre, span: Reference, table: Table }

const MarkdownBody = memo(({ source }: { source: string }) => (
  <Markdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} urlTransform={transformUrl} components={COMPONENTS}>
    {source}
  </Markdown>
))
MarkdownBody.displayName = 'MarkdownBody'

const isWebUrl = (url: string | undefined): url is string => /^(https?|mailto):/i.test(url ?? '')

/** The app window must never navigate away, so web links open in the user's browser. */
function useOpenExternal() {
  const { toast } = useToast()
  return (url: string) => { openUrl(url).catch(error => toast(`Could not open the link: ${errorMessage(error, 'Unknown error')}`)) }
}

function Link({ node: _node, href, children, ...props }: ComponentProps<'a'> & ExtraProps) {
  const openExternal = useOpenExternal()
  const content = <InsideLinkContext.Provider value={true}>{children}</InsideLinkContext.Provider>

  if (href?.startsWith('#')) {
    // Footnotes. The app keeps its own state in the URL hash, so scroll instead of navigating.
    const scroll = (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault()
      event.currentTarget.closest('.markdown')?.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({ block: 'nearest' })
    }
    return <a {...props} href={href} onClick={scroll}>{content}</a>
  }
  if (!isWebUrl(href)) return <span title={href || undefined}>{content}</span>

  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    openExternal(href)
  }
  return <a {...props} href={href} title={href} onClick={open} onAuxClick={event => event.preventDefault()}>{content}</a>
}

/** The content policy only allows embedded images. Remote ones are named and open in the browser. */
function Image({ src, alt }: ComponentProps<'img'> & ExtraProps) {
  const openExternal = useOpenExternal()
  const insideLink = useContext(InsideLinkContext)
  if (typeof src !== 'string' || !src) return <span className="markdown-image">{alt || 'Image'}</span>
  if (EMBEDDED_IMAGE.test(src)) return <img src={src} alt={alt ?? ''} />

  const label = <><Icon name="Image" size="sm" />{alt || src}</>
  if (insideLink || !isWebUrl(src)) return <span className="markdown-image" title={src}>{label}</span>
  return (
    <InlineAction role="link" className="markdown-image" title={`Open ${src}`} onClick={() => openExternal(src)}>
      {label}
      <Icon name="ExternalLink" size="sm" />
    </InlineAction>
  )
}

function Checkbox({ checked }: ComponentProps<'input'> & ExtraProps) {
  return <input type="checkbox" checked={!!checked} disabled readOnly aria-label={checked ? 'Done' : 'Not done'} />
}

function Pre({ node: _node, ...props }: ComponentProps<'pre'> & ExtraProps) {
  // Code blocks can scroll sideways in narrow or split panes, so they must be keyboard focusable.
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  return <pre tabIndex={0} {...props} />
}

function Table({ node: _node, ...props }: ComponentProps<'table'> & ExtraProps) {
  return <div className="markdown-table"><table {...props} /></div>
}

function Reference({ node, children, ...props }: ComponentProps<'span'> & ExtraProps) {
  const { symbols, issues } = useContext(MarkdownContext)
  const { dataIssue, dataSymbol } = node?.properties ?? {}
  if (typeof dataSymbol === 'string') {
    const hit = symbols.get(dataSymbol)
    return hit ? <SymbolMention name={dataSymbol} hit={hit} /> : children
  }
  if (typeof dataIssue === 'string') {
    const hasTitle = children !== dataIssue
    return hasTitle || issues.isIssue(dataIssue) ? <IssueReference id={dataIssue} title={hasTitle ? children : null} /> : children
  }
  return <span {...props}>{children}</span>
}

function IssueReference({ id, title }: { id: string; title: React.ReactNode }) {
  const { openTask } = useOpenTask()
  const task = useContext(MarkdownContext).issues.get(id)
  return (
    <InlineAction role="link" className="markdown-issue" title={task ? `${task.title} (${task.status.replace(/_/g, ' ')})` : `Open ${id}`} onClick={() => openTask(id)}>
      <span className="markdown-issue-id">{id}</span>
      {title && <> {title}</>}
    </InlineAction>
  )
}
