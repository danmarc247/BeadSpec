import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import type { UpdateAnswer, UpdatePlan } from '../../lib/openspec/updatePlan'
import { Button } from '../ui/Button'
import { Notice } from './parts'
import { invalidatePlanning } from './planning/saving'
import { UpdateQuestions } from './UpdateQuestions'

/** The plan of an update that would ask something first. */
const asking = (preview: Preview) => {
  const plan = preview.detail as Partial<UpdatePlan> | null | undefined
  return !preview.allowed && plan?.asks && !plan.failures?.length ? plan as UpdatePlan : null
}

interface Preview { token: string; command: string; allowed: boolean; detail: unknown }

/** Updates the instructions of the coding agents, after a look at the files that would change. */
export function UpdateInstructions({ project, onBusy }: { project: string; onBusy: (busy: boolean) => void }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [questions, setQuestions] = useState<UpdatePlan | null>(null)
  const [answer, setAnswer] = useState<UpdateAnswer | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reset = () => { setError(null); setPreview(null); setResult(null) }
  const run = async () => {
    if (busy) return
    setBusy(true)
    onBusy(true)
    reset()
    try {
      if (!preview) {
        const next = JSON.parse(await unwrap(commands.manageOpenSpec(project, 'preview-update', answer ?? ''))) as Preview
        const asked = answer ? null : asking(next)
        if (asked) setQuestions(asked)
        else setPreview(next)
      } else {
        setResult(await unwrap(commands.manageOpenSpec(project, 'update', `${answer ?? ''}#${preview.token}`)))
        setQuestions(null)
        setAnswer(null)
        void invalidatePlanning(client, project)
        void client.invalidateQueries({ queryKey: ['openspec-setup', project] })
      }
    } catch (reason) {
      setError(errorMessage(reason, 'Could not update instructions.'))
    } finally {
      setBusy(false)
      onBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <p>Refreshes the installed instructions of the coding agents with your current workflows. The review lists every file, including those outside this project.</p>
      {questions && <UpdateQuestions project={project} plan={questions} answer={answer} disabled={busy} onAnswer={next => { reset(); setAnswer(next) }} />}
      {preview && (
        <Notice tone="warning">
          <p>Review the command in <code>{project}</code>.</p>
          <code className="block py-2 select-text">{preview.command}</code>
          {preview.detail != null && <pre className="max-h-60 overflow-auto whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{JSON.stringify(preview.detail, null, 2)}</pre>}
          {!preview.allowed && <p>OpenSpec reported a problem. Read the details, then try again.</p>}
        </Notice>
      )}
      {error && <Notice role="alert" tone="danger">{error}</Notice>}
      {result !== null && <Notice role="status" tone="success">OpenSpec finished.<pre className="mt-1 whitespace-pre-wrap text-xs select-text [overflow-wrap:anywhere]">{result}</pre></Notice>}
      <div className="flex flex-wrap gap-2">
        {preview && <Button onClick={reset}>Cancel</Button>}
        <Button loading={busy} disabled={questions !== null && !answer || preview?.allowed === false} variant={preview ? 'primary' : 'secondary'} onClick={() => void run()}>
          {preview ? 'Update instructions' : 'Review update'}
        </Button>
      </div>
    </div>
  )
}
