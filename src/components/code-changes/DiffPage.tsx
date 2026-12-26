import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { ChangedFile, FilePatch, LinkedCommit, TraceSubject } from '../../bindings'
import { formatAbsolute } from '../../lib/format/date'
import { cn } from '../../lib/cn'
import { OpenInEditor } from '../editor/OpenInEditor'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { IconButton } from '../ui/IconButton'
import { Skeleton } from '../ui/Skeleton'
import { useToast } from '../../stores/toasts'
import type { DiffTarget, OpenDiff } from './openDiffs'
import { ExternalLink, LineCounts, Note, Problem } from './parts'
import { PatchView } from './PatchView'
import { shortHash } from './reasons'
import { SymbolLinks } from './SymbolLinks'
import { visibleText } from '../../lib/visibleText'
import { asTraceError, useCommitFiles, useCommitPatch, usePullRequestDiff } from './useTrace'

interface DiffPageProps {
  project: string
  /** The issue or change the diff was opened from. Without one, the links to Impact are left out. */
  subject?: TraceSubject
  diff: OpenDiff
  onSelect: (path: string) => void
  onBack: () => void
  /** The page that Back leads to. */
  backLabel?: string
}

/** Files and changed lines of one commit or pull request. */
export function DiffPage({ project, subject, diff: { target, path }, onSelect, onBack, backLabel = 'Code changes' }: DiffPageProps) {
  const commit = target.kind === 'commit' ? target.commit : null
  const pull = target.kind === 'pull' ? target.pull : null
  const commitFiles = useCommitFiles(project, commit?.hash ?? null)
  const pullDiff = usePullRequestDiff(project, pull?.number ?? null)
  const source = commit ? commitFiles : pullDiff
  const files = source.data?.files ?? []
  const index = Math.max(0, files.findIndex(file => file.path === path))
  const file: ChangedFile | undefined = files[index]
  const commitPatch = useCommitPatch(project, commit?.hash ?? null, file)
  const patch = commit ? commitPatch.data : pullDiff.data?.patches[index]

  const region = useRef<HTMLDivElement>(null)
  const hunk = useRef(-1)
  useEffect(() => {
    hunk.current = -1
    if (region.current) region.current.scrollTop = 0
  }, [file?.path])

  function moveHunk(step: 1 | -1) {
    const hunks = region.current?.querySelectorAll<HTMLElement>('[data-hunk]')
    if (!hunks?.length) return
    hunk.current = Math.min(hunks.length - 1, Math.max(0, hunk.current + step))
    hunks[hunk.current].focus({ preventScroll: true })
    hunks[hunk.current].scrollIntoView({ block: 'start' })
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'n' || event.key === 'p') {
      event.preventDefault()
      moveHunk(event.key === 'n' ? 1 : -1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      onBack()
    } else if (['ArrowDown', 'ArrowUp', ' '].includes(event.key)) {
      // These scroll the diff here. Outside they belong to the issue list.
      event.stopPropagation()
    }
  }

  return (
    // The keys work on whatever has the focus inside.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="flex h-full flex-col" onKeyDown={onKeyDown}>
      <Header target={target} onBack={onBack} backLabel={backLabel} />
      {source.error ? (
        <div className="px-(--gutter) py-2" data-patch tabIndex={-1}>
          <Problem error={asTraceError(source.error)} retry={() => void source.refetch()} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col @regular:flex-row">
          <div className="max-h-[35%] shrink-0 overflow-y-auto border-b border-(--color-border) @regular:max-h-none @regular:w-64 @regular:border-r @regular:border-b-0">
            {!source.data ? (
              <div role="status" aria-label="Loading files" className="space-y-2 p-3">
                <Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-3/5" /><Skeleton className="h-4 w-2/3" />
              </div>
            ) : (
              <>
                <FileList files={files} current={index} onSelect={onSelect} />
                <Missing
                  shown={files.length}
                  total={commitFiles.data?.total ?? files.length}
                  incomplete={source.data.incomplete}
                />
              </>
            )}
          </div>
          <div
            ref={region} data-patch role="region" aria-label={file ? `Changes in ${visibleText(file.path)}` : 'Changes'}
            // A scrolling area has to be reachable with the keyboard.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto focus-visible:outline-offset-[-2px]"
          >
            {source.data && files.length === 0 && <div className="px-(--gutter) py-2"><Note>This change has no files.</Note></div>}
            {file && (
              <>
                <FileHeader project={project} file={file} patch={patch} onMove={moveHunk} />
                {patch && subject && <SymbolLinks project={project} subject={subject} target={target} file={file} patch={patch} />}
                <FileChanges
                  file={file} patch={patch} error={commit ? commitPatch.error : null} retry={() => void commitPatch.refetch()}
                  command={commit ? showCommand(commit, file.path) : `gh pr diff ${shellWord(pull!.url)}`}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Header({ target, onBack, backLabel }: { target: DiffTarget; onBack: () => void; backLabel: string }) {
  const body = target.kind === 'commit' ? visibleText(target.commit.body) : ''
  return (
    <div className="shrink-0 border-b border-(--color-border) px-(--gutter) py-2">
      <Button variant="ghost" size="xs" className="-ml-2" leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={onBack}>
        {backLabel}
      </Button>
      <h3 className="mt-1 text-sm font-semibold text-(--color-fg) [overflow-wrap:anywhere]">
        {visibleText(target.kind === 'commit' ? target.commit.subject : target.pull.title)}
      </h3>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs text-(--color-fg-subtle)">
        {target.kind === 'commit' ? (
          <>
            <CopyText text={target.commit.hash} shown={shortHash(target.commit.hash)} />
            <span>{visibleText(target.commit.author)}</span>
            <span>{formatAbsolute(target.commit.date, { includeTime: true })}</span>
            {target.commit.is_merge && <span>Merge: shows what it brought into the branch</span>}
          </>
        ) : (
          <>
            <span className="font-mono">#{target.pull.number}</span>
            <span className="font-mono [overflow-wrap:anywhere]">{visibleText(target.pull.branch)} → {visibleText(target.pull.base)}</span>
            <LineCounts additions={target.pull.additions} deletions={target.pull.deletions} />
            <ExternalLink url={target.pull.url} label={`Open #${target.pull.number} on GitHub`} />
          </>
        )}
      </div>
      {body && (
        <details className="mt-1 text-xs text-(--color-fg-muted)">
          <summary className="cursor-default select-none">Full message</summary>
          <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{body}</p>
        </details>
      )}
    </div>
  )
}

const STATUS: Record<ChangedFile['status'], string | null> = {
  added: 'New', modified: null, deleted: 'Deleted', renamed: 'Renamed', copied: 'Copied', type_changed: 'Type changed',
}

function FileList({ files, current, onSelect }: { files: ChangedFile[]; current: number; onSelect: (path: string) => void }) {
  const nav = useRef<HTMLElement>(null)
  const items = () => [...(nav.current?.querySelectorAll<HTMLElement>('button') ?? [])]

  function onKeyDown(event: KeyboardEvent) {
    const from = items().indexOf(event.target as HTMLElement)
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: files.length - 1 }[event.key]
    if (to === undefined || from === -1) return
    event.preventDefault()
    const next = Math.min(files.length - 1, Math.max(0, to))
    items()[next].focus()
    // While a key is held only the focus moves; releasing it loads the file.
    if (!event.repeat) onSelect(files[next].path)
  }

  function onKeyUp(event: KeyboardEvent) {
    const at = items().indexOf(event.target as HTMLElement)
    if (at !== -1 && at !== current && event.key.startsWith('Arrow')) onSelect(files[at].path)
  }

  return (
    // The keys belong to the buttons inside, which form one stop for Tab.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <nav ref={nav} aria-label="Changed files" onKeyDown={onKeyDown} onKeyUp={onKeyUp} className="p-1">
      {files.map((file, i) => {
        const cut = file.path.lastIndexOf('/') + 1
        return (
          <Button
            key={file.path} variant="ghost" tabIndex={i === current ? 0 : -1} aria-current={i === current || undefined}
            onClick={() => onSelect(file.path)}
            className={cn(
              'block h-auto w-full px-2 py-1 text-left font-normal whitespace-normal focus-visible:outline-offset-[-2px]',
              i === current && 'bg-(--color-accent-subtle) hover:bg-(--color-accent-subtle)',
            )}
          >
            <span className="flex items-baseline justify-between gap-2 text-xs text-(--color-fg)">
              <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{visibleText(file.path.slice(cut))}</span>
              {!file.is_binary && <LineCounts additions={file.additions} deletions={file.deletions} />}
            </span>
            <span className="flex items-baseline justify-between gap-2 text-2xs text-(--color-fg-subtle)">
              <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{visibleText(file.path.slice(0, cut))}</span>
              <span className="shrink-0">{[STATUS[file.status], file.is_binary && 'Binary'].filter(Boolean).join(', ')}</span>
            </span>
          </Button>
        )
      })}
    </nav>
  )
}

function Missing({ shown, total, incomplete }: { shown: number; total: number; incomplete: boolean }) {
  if (total <= shown && !incomplete) return null
  return (
    <div className="px-3 pb-2">
      <Note>
        {total > shown && <>{shown.toLocaleString()} of {total.toLocaleString()} files shown. </>}
        {incomplete && 'The change is too large to read completely. Files at the end are missing.'}
      </Note>
    </div>
  )
}

/** The first line that is new, or else the place of the first change. */
function firstChange(patch: FilePatch | undefined): number | null {
  const hunk = patch?.hunks[0]
  if (!hunk) return null
  return hunk.lines.find(line => line.old_line === null && line.new_line !== null)?.new_line ?? Math.max(1, hunk.new_start)
}

function FileHeader({ project, file, patch, onMove }: {
  project: string; file: ChangedFile; patch: FilePatch | undefined; onMove: (step: 1 | -1) => void
}) {
  const hasHunks = (patch?.hunks.length ?? 0) > 0
  return (
    <div className="flex items-start gap-2 px-(--gutter) pt-2">
      <div className="min-w-0 flex-1 text-xs text-(--color-fg-muted)">
        <h4 className="font-mono text-(--color-fg) [overflow-wrap:anywhere]">{visibleText(file.path)}</h4>
        {file.old_path && (
          <p className="[overflow-wrap:anywhere]">{file.status === 'copied' ? 'Copied' : 'Renamed'} from <span className="font-mono">{visibleText(file.old_path)}</span></p>
        )}
        {file.mode_change && <p>File mode changed: <span className="font-mono">{file.mode_change}</span></p>}
      </div>
      {file.status !== 'deleted' && <OpenInEditor project={project} root="repository" path={file.path} line={firstChange(patch)} />}
      {hasHunks && (
        <div className="flex shrink-0">
          <IconButton size="sm" label="Previous change" shortcut="P" onClick={() => onMove(-1)}><Icon name="ChevronUp" size="sm" /></IconButton>
          <IconButton size="sm" label="Next change" shortcut="N" onClick={() => onMove(1)}><Icon name="ChevronDown" size="sm" /></IconButton>
        </div>
      )}
    </div>
  )
}

function FileChanges({ file, patch, error, retry, command }: {
  file: ChangedFile
  patch: FilePatch | undefined
  error: unknown
  retry: () => void
  command: string
}) {
  const note = (text: string) => <div className="px-(--gutter) py-1"><Note>{text}</Note></div>
  if (file.is_binary) return note('This is a binary file, so there are no lines to compare.')
  if (error && !patch) return <div className="px-(--gutter) py-1"><Problem error={asTraceError(error)} retry={retry} /></div>
  if (!patch) {
    return (
      <div role="status" aria-label="Loading the changes" className="space-y-2 px-(--gutter) py-3">
        <Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-3/5" />
      </div>
    )
  }
  if (patch.total_lines === 0 && !patch.incomplete) {
    if (file.additions + file.deletions > 0) return note('The changed lines could not be read.')
    return note(file.status === 'added' || file.status === 'deleted' ? 'The file is empty.' : 'The content did not change.')
  }
  const isCut = patch.incomplete || patch.total_lines > patch.shown_lines
  return (
    <>
      <PatchView patch={patch} />
      {isCut && (
        <div className="px-(--gutter) pb-3">
          <Note>
            First {patch.shown_lines.toLocaleString()} of {patch.incomplete && 'at least '}{patch.total_lines.toLocaleString()} lines shown.
            To see everything, run <CopyText text={command} />
          </Note>
        </div>
      )}
    </>
  )
}

function CopyText({ text, shown = text }: { text: string; shown?: string }) {
  const { toast } = useToast()
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast(`Copied ${shown}`)
    } catch {
      toast('Could not copy the text')
    }
  }
  return (
    <span className="inline-flex max-w-full items-center gap-0.5">
      <code className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">{shown}</code>
      <IconButton size="sm" label={`Copy ${shown}`} onClick={() => void copy()}><Icon name="Copy" size="sm" /></IconButton>
    </span>
  )
}

function showCommand({ hash, is_merge }: LinkedCommit, path: string): string {
  const short = shortHash(hash)
  // "git show" leaves most files of a merge out.
  return `git ${is_merge ? `diff ${short}^1 ${short}` : `show ${short}`} -- ${shellWord(path)}`
}

/** Quoted for a POSIX shell when the path needs it. */
const shellWord = (path: string) => /^[\w./:@+-]+$/.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`
