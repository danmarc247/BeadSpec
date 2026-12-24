import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { CodeScan, CodeScanSource, FindingIssue } from '../../bindings'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useOpenTask } from '../../hooks/useOpenTask'
import { useActiveProject, useWorkspaceContext } from '../../hooks/useProject'
import { contextLabels } from '../../hooks/useIssueForm'
import { useViewFilters } from '../../hooks/useViewFilters'
import { commands, unwrap } from '../../ipc'
import { importable } from '../../lib/code-scan/groups'
import { errorMessage } from '../../lib/errorMessage'
import { projectBaseName } from '../../lib/projectPath'
import { closeCodeScan, useCodeScan } from '../../stores/codeScan'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon, type IconName } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { FindingList } from './FindingList'
import { ImportResult } from './ImportResult'
import { scanFilters } from './scanFilters'
import { useImport } from './useImport'

/** Creates issues from the findings of a code scan. It stays with the project it was opened in. */
export function CodeScanDialog() {
  const openFor = useCodeScan(state => state.openFor)
  const active = useActiveProject()
  const isHere = openFor !== null && openFor === active
  useEffect(() => { if (openFor !== null && !isHere) closeCodeScan() }, [openFor, isHere])
  return isHere && <CodeScanImport key={openFor} project={openFor} />
}

/** Helps to find the imported issues again. */
const LABEL = 'code-scan'
/** From this number on, the button asks once more. */
const MANY = 50
const NO_FINDINGS: CodeScan['findings'] = []
const issues = (count: number) => `${count} ${count === 1 ? 'issue' : 'issues'}`

function CodeScanImport({ project }: { project: string }) {
  const client = useQueryClient()
  const { openTask } = useOpenTask()
  const [source, setSource] = useState<CodeScanSource | null>(null)
  const [pickProblem, setPickProblem] = useState<string | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [isAsking, setAsking] = useState(false)
  const context = useWorkspaceContext()
  const labels = useMemo(() => [...contextLabels(context), LABEL], [context])

  const key = ['code-scan', project, source]
  const scan = useQuery({
    queryKey: key,
    queryFn: () => unwrap(commands.readCodeScan(project, source!)),
    enabled: source !== null,
    retry: false, staleTime: Infinity, gcTime: 0,
  })
  const findings = scan.data?.findings ?? NO_FINDINGS
  const view = useViewFilters('code-scan', scanFilters, findings)

  const addIssues = (created: Map<string, FindingIssue>) => {
    if (created.size === 0) return
    client.setQueryData<CodeScan>(key, data => data && {
      ...data, findings: data.findings.map(found => ({ ...found, issue: found.issue ?? created.get(found.finding.key) ?? null })),
    })
    setSelected(before => new Set([...before].filter(id => !created.has(id))))
    void invalidateProjectData(client, project)
  }
  const { state: progress, run, stop, forget } = useImport(project, labels, addIssues)
  const running = progress?.running === true

  const choose = (next: CodeScanSource | null) => {
    setSource(next)
    setSelected(new Set())
    setAsking(false)
    setPickProblem(null)
    forget()
  }
  const pickFile = async () => {
    try {
      const path = await unwrap(commands.pickScanFile())
      if (path) choose({ kind: 'file', path })
    } catch (error) {
      setPickProblem(errorMessage(error))
    }
  }

  const chosen = importable(findings).filter(({ finding }) => selected.has(finding.key))
  const visible = useMemo(() => new Set(view.rows.map(({ finding }) => finding.key)), [view.rows])
  const hidden = chosen.filter(({ finding }) => !visible.has(finding.key)).length
  const create = () => {
    if (chosen.length >= MANY && !isAsking) return setAsking(true)
    setAsking(false)
    void run(chosen)
  }

  const content = useRef<HTMLDivElement>(null)
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) closeCodeScan() }}>
      <Dialog.Content
        ref={content}
        size="wide"
        data-tour="code-scan"
        aria-describedby={undefined}
        className={source ? 'h-[85vh] max-w-4xl' : undefined}
        // Closing would hide the progress; Stop ends it first.
        // In the search, Escape clears the text first, as in the views.
        onEscapeKeyDown={event => { if (running || (event.target === view.searchRef.current && view.state.search)) event.preventDefault() }}
        onInteractOutside={event => { if (running) event.preventDefault() }}
      >
        <Dialog.Header>
          Import from a code scan <span className="text-sm font-normal text-(--color-fg-subtle)">into {projectBaseName(project)}</span>
        </Dialog.Header>

        {source === null ? (
          <Sources problem={pickProblem} onFile={() => void pickFile()} onComments={() => choose({ kind: 'comments' })} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <SourceLine source={source} scan={scan.data} disabled={running} onBack={() => choose(null)} />
            {progress && !running && <ImportResult result={progress} />}
            {scan.error ? (
              <ErrorState
                title={source.kind === 'file' ? 'This file could not be read' : 'The comments could not be read'}
                description={errorMessage(scan.error)}
                retry={() => void scan.refetch()}
              />
            ) : scan.isPending ? (
              <div role="status" aria-label="Reading findings" className="p-5"><TaskRowSkeleton /><TaskRowSkeleton /><TaskRowSkeleton /></div>
            ) : findings.length === 0 ? (
              <EmptyState
                icon={<Icon name="CircleCheck" size="lg" />}
                title="No findings"
                description={source.kind === 'file' ? 'The scan in this file has nothing that needs work.' : 'No TODO or FIXME comment was found in the files of this project.'}
              />
            ) : (
              <>
                <ViewFilterBar view={view} />
                {view.rows.length === 0 ? <NoMatches view={view} /> : (
                  <FindingList
                    findings={view.rows}
                    selected={selected}
                    disabled={running}
                    onSelect={next => { setSelected(next); setAsking(false) }}
                    onOpenIssue={id => { closeCodeScan(); openTask(id, { pin: true }) }}
                  />
                )}
              </>
            )}
          </div>
        )}

        <Dialog.Footer>
          {running ? (
            <>
              <progress aria-label="Creating issues" className="mr-2 h-1.5 flex-1 accent-(--color-accent)" value={progress.done} max={progress.total} />
              <span role="status" className="text-xs tabular-nums text-(--color-fg-muted)">{progress.done} of {progress.total}</span>
              <Button onClick={stop}>Stop</Button>
            </>
          ) : (
            <>
              <span role="status" className="mr-auto text-xs text-(--color-fg-muted)">
                {isAsking
                  ? `This creates ${issues(chosen.length)}, one for each finding.`
                  : chosen.length > 0 && `${chosen.length} selected${hidden > 0 ? `, ${hidden} of them hidden by filters` : ''}`}
              </span>
              <Button onClick={() => (isAsking ? setAsking(false) : closeCodeScan())}>{isAsking ? 'Cancel' : 'Close'}</Button>
              {source && findings.length > 0 && (
                <Button variant="primary" disabled={chosen.length === 0} onClick={create}>
                  {isAsking ? `Yes, create ${issues(chosen.length)}` : chosen.length === 0 ? 'Create issues' : `Create ${issues(chosen.length)}`}
                </Button>
              )}
            </>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}

function Sources({ problem, onFile, onComments }: { problem: string | null; onFile: () => void; onComments: () => void }) {
  return (
    <div className="space-y-3 px-5 py-4 text-sm">
      <p className="text-(--color-fg-muted)">
        Create issues from problems that were found in the code. You choose the findings first. A finding that has an issue already is not imported again.
      </p>
      <Source icon="FileCode" title="A SARIF file" button="Choose a file…" onClick={onFile}>
        The result of a code scanner, for example CodeQL, Semgrep, ESLint or Trivy. Run the scanner yourself and let it write a file in the SARIF format. BeadSpec+ only reads the file.
      </Source>
      {problem && <p role="alert" className="text-(--color-danger-fg)">{problem}</p>}
      <Source icon="MessageSquare" title="TODO and FIXME comments" button="Find comments" onClick={onComments}>
        Comments in the files of this project, without files that Git ignores.
      </Source>
    </div>
  )
}

interface SourceProps { icon: IconName; title: string; button: string; onClick: () => void; children: string }

function Source({ icon, title, button, onClick, children }: SourceProps) {
  return (
    <section className="flex items-center gap-4 rounded-lg bg-(--color-bg) px-4 py-3">
      <Icon name={icon} size="lg" className="shrink-0 text-(--color-fg-muted)" />
      <div className="min-w-0 flex-1">
        <h3 className="font-medium text-(--color-fg)">{title}</h3>
        <p className="mt-0.5 text-xs text-(--color-fg-muted)">{children}</p>
      </div>
      <Button onClick={onClick}>{button}</Button>
    </section>
  )
}

function SourceLine({ source, scan, disabled, onBack }: { source: CodeScanSource; scan: CodeScan | undefined; disabled: boolean; onBack: () => void }) {
  const name = source.kind === 'file' ? source.path.split(/[\\/]/).pop() : 'TODO and FIXME comments'
  const facts = scan ? [
    source.kind === 'file' && scan.tools.join(', '),
    scan.total > scan.findings.length && `only the first ${scan.findings.length.toLocaleString('en')} of ${scan.total.toLocaleString('en')} findings are shown`,
    scan.settled > 0 && `${scan.settled.toLocaleString('en')} passed, fixed or suppressed results left out`,
  ].filter(Boolean) : []
  return (
    <div className="flex shrink-0 items-center gap-3 px-5 py-2.5 text-sm">
      <Button size="sm" variant="ghost" disabled={disabled} leadingIcon={<Icon name="ArrowLeft" size="sm" />} onClick={onBack}>Back</Button>
      <p className="min-w-0 truncate">
        <span className="font-medium text-(--color-fg)">{name}</span>
        {facts.length > 0 && <span className="text-(--color-fg-muted)"> · {facts.join(' · ')}</span>}
      </p>
    </div>
  )
}
