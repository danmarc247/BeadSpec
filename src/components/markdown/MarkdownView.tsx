import { memo, useContext, useMemo, useRef, type ComponentProps, type MouseEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { openUrl } from '@tauri-apps/plugin-opener'
import Markdown, { defaultUrlTransform, type Components, type ExtraProps, type Options } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Processor } from 'unified'
import type { SymbolHit, Task } from '../../bindings'
import { useAppState } from '../../contexts/HashStateContext'
import { commands, unwrap } from '../../ipc'
import { cn } from '../../lib/cn'
import { useWorkspaceStore } from '../../stores/workspace'
import { Icon } from '../ui/Icon'
import { useToast } from '../ui/useToast'
import { InlineAction } from './InlineAction'
import { InsideLinkContext, IssueIndex, MarkdownContext } from './markdownContext'
import { extractCandidateSymbols, rehypeReferences } from './references'
import { SymbolMention } from './SymbolMention'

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
  return (
    <MarkdownContext.Provider value={context}>
      <div className={cn('markdown', className)}>
        <MarkdownBody source={source} />
      </div>
    </MarkdownContext.Provider>
  )
}

const NO_SYMBOLS: ReadonlyMap<string, SymbolHit> = new Map()

function useSymbols(source: string, project: string | null) {
  const names = useMemo(() => extractCandidateSymbols(source), [source])
  const { data } = useQuery({
    queryKey: ['symbol-hits', project, names],
    queryFn: async () => {
      const hits = await unwrap(commands.lookupSymbols(project!, names))
      return new Map(names.flatMap((name, i) => hits[i] ? [[name, hits[i]] as const] : []))
    },
    enabled: !!project && names.length > 0,
    staleTime: 5 * 60_000,
    // GitNexus is optional. Without it the text is simply not annotated.
    retry: false,
  })
  return data ?? NO_SYMBOLS
}

function useIssueIndex(project: string | null) {
  const client = useQueryClient()
  const lists = client.getQueriesData<{ tasks: Task[] }>({ queryKey: ['tasks', project] })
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

const COMPONENTS: Components = { a: Link, img: Image, input: Checkbox, span: Reference, table: Table }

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
  return (url: string) => { openUrl(url).catch(error => toast(`Could not open the link: ${String(error)}`)) }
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
  const { setState } = useAppState()
  const openPreview = useWorkspaceStore(s => s.openPreview)
  const task = useContext(MarkdownContext).issues.get(id)
  const open = () => {
    openPreview(id)
    setState({ view: 'all' })
  }
  return (
    <InlineAction role="link" className="markdown-issue" title={task ? `${task.title} (${task.status.replace(/_/g, ' ')})` : `Open ${id}`} onClick={open}>
      <span className="markdown-issue-id">{id}</span>
      {title && <> {title}</>}
    </InlineAction>
  )
}
