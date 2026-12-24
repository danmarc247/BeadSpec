import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { isWslProject } from '../../lib/projectPath'
import { ExternalLink } from '../agent-environments/SupportTable'
import { Button } from '../ui/Button'
import { Choice } from '../ui/Choice'
import { Dialog } from '../ui/Dialog'
import { Notice } from './parts'

/** Copies a downloaded workflow into this project, or for all projects. */
export function ImportWorkflow({ project, onClose }: { project: string; onClose: () => void }) {
  const client = useQueryClient()
  const [folder, setFolder] = useState('')
  const [forAll, setForAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<string | null>(null)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setImported(null)
    try { await work() } catch (reason) { setError(errorMessage(reason)) }
    setBusy(false)
  }
  const pick = () => run(async () => { setFolder(await unwrap(commands.pickFolder(folder || null)) ?? folder) })
  const copy = () => run(async () => {
    setImported(await unwrap(commands.importWorkflow(project, folder, forAll)))
    setFolder('')
    await Promise.all([client.invalidateQueries({ queryKey: ['spec-schemas'] }), client.invalidateQueries({ queryKey: ['workflow-definitions'] })])
  })
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose() }}>
      <Dialog.Content>
        <Dialog.Header>Import a workflow</Dialog.Header>
        <Dialog.Body className="@container space-y-4">
          <p>The <ExternalLink label="OpenSpec community" url="https://openspec.dev/docs/community" /> and other teams share workflows as folders with a file schema.yaml. Download the repository first, then choose the folder of one workflow. Read its templates before you use it, because they become instructions for your agents.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy} onClick={() => void pick()}>Choose folder…</Button>
            <span className="min-w-0 flex-1 basis-48 font-mono text-xs text-(--color-fg) [overflow-wrap:anywhere]">{folder || 'No folder chosen'}</span>
          </div>
          <div role="radiogroup" aria-label="Where to use it" className="grid gap-2 @compact:grid-cols-2">
            <Choice name="workflow-place" value="project" checked={!forAll} onChoose={() => setForAll(false)} mark={false}>
              <span><span className="block font-medium">This project</span><span className="block text-xs text-(--color-fg-muted)">Copied to openspec/schemas, for everyone who works on the project</span></span>
            </Choice>
            {!isWslProject(project) && (
              <Choice name="workflow-place" value="all" checked={forAll} onChoose={() => setForAll(true)} mark={false}>
                <span><span className="block font-medium">All projects</span><span className="block text-xs text-(--color-fg-muted)">Copied to your own OpenSpec folder on this computer</span></span>
              </Choice>
            )}
          </div>
          {error && <Notice tone="danger" role="alert"><span className="whitespace-pre-wrap">{error}</span></Notice>}
          {imported && <Notice tone="success" role="status">The workflow “{imported}” can be chosen for new changes now.</Notice>}
        </Dialog.Body>
        <Dialog.Footer>
          <Button disabled={busy} onClick={onClose}>{imported ? 'Close' : 'Cancel'}</Button>
          <Button variant="primary" loading={busy} disabled={!folder} onClick={() => void copy()}>Import workflow</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
