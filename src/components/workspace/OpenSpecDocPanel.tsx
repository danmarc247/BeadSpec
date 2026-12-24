import { useQuery } from '@tanstack/react-query'
import { listChanges, readChangeArtifact } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { useWorkspaceStore } from '../../stores/workspace'
import { MarkdownView } from '../markdown/MarkdownView'
import { buildOpenSpecDocReferences } from './openSpecDocReferences'
import type { ChangeInfo } from '../../bindings'
import type { OpenSpecDocReference } from './openSpecDocReferences'
import { OpenInEditor } from '../editor/OpenInEditor'
import { Button } from '../ui/Button'

interface OpenSpecDocPanelProps {
  change: string
  artifact: string
}

export function OpenSpecDocPanel({ change, artifact }: OpenSpecDocPanelProps) {
  const projectPath = useActiveProject()
  const openDocTab = useWorkspaceStore((s) => s.openDocTab)

  const { data: content, isLoading, isError } = useQuery({
    queryKey: ['openspec-doc', projectPath, change, artifact],
    queryFn: () => readChangeArtifact(projectPath ?? '', change, artifact),
    enabled: !!projectPath,
  })
  const { data: changes } = useQuery<ChangeInfo[]>({
    queryKey: ['openspec-changes', projectPath],
    queryFn: () => listChanges(projectPath ?? ''),
    enabled: !!projectPath,
    staleTime: 60_000,
  })
  const changeInfo = changes?.find((candidate) => (
    candidate.name === change || candidate.slug === change
  ))
  const docReferences = buildOpenSpecDocReferences(changeInfo, artifact)

  if (isLoading) return <LoadingSkeleton />
  if (isError || !content) return (
    <div className="p-6 text-sm text-(--color-fg-subtle)">Could not load this artifact.</div>
  )

  return (
    <div data-scroller tabIndex={-1} className="h-full overflow-y-auto p-6 outline-none">
      <div className="mb-4 flex items-center gap-2">
        <div className="min-w-0 font-mono text-xs break-words text-(--color-fg-subtle)">{change}/{artifact}</div>
        {projectPath && <OpenInEditor project={projectPath} root="project" path={`openspec/changes/${changeInfo?.is_archived ? 'archive/' : ''}${changeInfo?.name ?? change}/${artifact}`} />}
      </div>
      <OpenSpecDocReferenceNav
        references={docReferences}
        onOpen={(nextArtifact) => openDocTab(change, nextArtifact)}
      />
      <MarkdownView source={content} project={projectPath} />
    </div>
  )
}

function OpenSpecDocReferenceNav({
  references,
  onOpen,
}: {
  references: OpenSpecDocReference[]
  onOpen: (artifact: string) => void
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-1.5 border-b border-(--color-border)/70 pb-3">
      <span className="mr-1 text-xs text-(--color-fg-subtle)">Docs</span>
      {references.map((reference) => {
        const baseClass = [
          'rounded border px-2 py-1 text-xs transition-colors',
          reference.current
            ? 'border-(--color-accent) bg-(--color-surface-hi) text-(--color-accent)'
            : reference.present
              ? 'border-(--color-border-strong) text-(--color-fg-muted) hover:border-(--color-fg-subtle) hover:bg-(--color-surface-hi)/60 hover:text-(--color-fg)'
              : 'cursor-not-allowed border-(--color-border) text-(--color-fg-subtle) opacity-60',
        ].join(' ')

        if (reference.current || !reference.present) {
          return (
            <span
              key={reference.artifact}
              aria-current={reference.current ? 'page' : undefined}
              className={baseClass}
            >
              {reference.label}
            </span>
          )
        }

        return (
          <Button
            key={reference.artifact}
            variant="ghost"
            size="xs"
            type="button"
            onClick={() => onOpen(reference.artifact)}
            className={baseClass}
          >
            {reference.label}
          </Button>
        )
      })}
    </div>
  )
}

function LoadingSkeleton() {
  return (
    <div className="p-6 space-y-3 animate-pulse">
      {[80, 60, 90, 50, 70].map((w, i) => (
        <div key={i} className="h-3 bg-(--color-surface-hi) rounded" style={{ width: `${w}%` }} />
      ))}
    </div>
  )
}
