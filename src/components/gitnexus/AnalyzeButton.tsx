import type { GitnexusError, GitnexusStatus } from '../../bindings'
import { useViewOnlyProps } from '../../hooks/useProjectPermission'
import { openHelp, topicPage } from '../../stores/help'
import { useHelpAudience } from '../help/useHelp'
import { Button } from '../ui/Button'
import { useGitnexusAnalyze } from './useGitnexus'

export function AnalyzeButton({ project, label, analyzing, rebuild = false, disabled = false, size = 'sm' }: {
  project: string
  label: string
  analyzing: boolean
  rebuild?: boolean
  disabled?: boolean
  size?: 'sm' | 'lg'
}) {
  const viewOnly = useViewOnlyProps(project)
  const analyze = useGitnexusAnalyze(project)
  const busy = analyzing || analyze.isPending
  return (
    <Button variant="primary" size={size} loading={busy} disabled={disabled} onClick={() => analyze.mutate({ rebuild })} {...viewOnly}>
      {busy ? 'Indexing…' : label}
    </Button>
  )
}

const ADVICE: Partial<Record<GitnexusError['kind'], string>> = {
  out_of_memory: 'Close other programs and try again. In a large project, list folders that do not matter, such as generated code, in a file .gitnexusignore.',
  timeout: 'BeadSpec+ stops it after 30 minutes. List folders that do not matter, such as generated code, in a file .gitnexusignore and try again.',
}

export function AnalyzeFailure({ error }: { error: GitnexusError | null | undefined }) {
  const audience = useHelpAudience()
  if (!error) return null
  return (
    <div className="space-y-1 text-xs">
      <p role="alert" className="text-(--color-danger)">Indexing failed: {error.message} {ADVICE[error.kind]}</p>
      {audience === 'developer' && (
        <Button variant="link" className="border-0 text-sm font-normal" onClick={() => openHelp(topicPage('gitnexus.failed'))}>
          What to do when indexing fails
        </Button>
      )}
    </div>
  )
}

export function describeStaleness(status: GitnexusStatus): string {
  const behind = status.commits_behind
  if (!behind) return 'The index was built from another commit.'
  return `The index is ${behind} ${behind === 1 ? 'commit' : 'commits'} behind.`
}
