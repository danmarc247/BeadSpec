import { useState } from 'react'
import { artifactLabel } from '../../lib/openspec/stages'
import { Button } from '../ui/Button'
import { ReportPanel } from './WorkspaceTools'

export function ArtifactInstructions({ project, change, artifacts }: { project: string; change: string; artifacts: string[] }) {
  const [selected, select] = useState('')
  const stages = [...new Set([...artifacts, 'apply', 'archive'])]
  return (
    <div className="space-y-3">
      <Button size="sm" aria-expanded={!!selected} onClick={() => select(selected ? '' : stages[0])}>
        {selected ? 'Hide workflow instructions' : 'Show workflow instructions'}
      </Button>
      {selected && <div className="space-y-3 rounded-lg border border-(--color-border) p-4 text-sm">
        <label className="flex flex-wrap items-center gap-2">Instructions for
          <select className="rounded border border-(--color-border-control) bg-(--color-bg) p-1" value={selected} onChange={event => select(event.target.value)}>
            {stages.map(id => <option key={id} value={id}>{artifactLabel(id)}</option>)}
          </select>
        </label>
        <p>These are the instructions from your project. Opening them runs no lifecycle actions.</p>
        <ReportPanel key={selected} project={project} report={`artifact:${selected}:${change}`} showCommand={false} />
      </div>}
    </div>
  )
}
