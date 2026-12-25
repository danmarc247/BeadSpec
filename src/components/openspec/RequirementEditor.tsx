import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { ChangeSource } from '../../bindings'
import type { ReviewActions } from '../../hooks/useSpecReview'
import { invalidateSpecs } from '../../hooks/useSpecReview'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { editProblem, readRequirement, requirementKey, type ReviewItem } from '../../lib/openspec/review'
import { draftId, useSpecDrafts } from '../../stores/specDrafts'
import { Button } from '../ui/Button'
import { DraftForm } from './Comments'
import { Notice } from './parts'
import { StoreLine } from './PlanningStore'

interface RequirementEditorProps {
  project: string
  source: ChangeSource
  item: ReviewItem
  actions: ReviewActions
  /** The requirement has a new key when its heading changed. */
  onSaved: (key: string) => void
}

/** Edits the Markdown of one requirement. Other parts of the file are not touched. */
export function RequirementEditor({ project, source, item, actions, onSaved }: RequirementEditorProps) {
  const client = useQueryClient()
  const id = draftId(project, source.change, item.key, { kind: 'edit' })
  const draft = useSpecDrafts(state => state.drafts[id])
  const setDraft = useSpecDrafts(state => state.setDraft)
  const [error, setError] = useState<string | null>(null)
  if (!draft) return null

  const { requirement, path } = item
  const changedMeanwhile = draft.base !== requirement.text

  const save = async (text: string) => {
    const file = source.capabilities.find(capability => capability.id === item.capability)?.delta
    if (!file) return false
    setError(null)
    try {
      const { start, end } = requirement.range
      const result = await unwrap(commands.saveRequirement(project, source.change, { path, expected_hash: file.hash, start, end, text }))
      if (result.outcome === 'conflict') {
        // Reloading moves the section if needed, or shows that this requirement changed too.
        await invalidateSpecs(client, project)
        setError('This file was changed in the meantime, so nothing was saved. The newest version is loaded now. Check it, then save again.')
        return false
      }
      const name = readRequirement(text)?.name ?? requirement.name
      const key = requirementKey(item.capability, name)
      if (name !== requirement.name) await actions.update({ action: 'rename_requirement', from: item.key, to: key })
      await invalidateSpecs(client, project)
      onSaved(name === requirement.name ? item.key : key)
      return true
    } catch (reason) {
      setError(`Could not save: ${errorMessage(reason, 'Unknown error')}`)
      return false
    }
  }

  return (
    <div className="space-y-2">
      <StoreLine project={project} />
      {error && <Notice tone="danger" role="alert">{error}</Notice>}
      {changedMeanwhile && (
        <Notice tone="warning" role="alert">
          This requirement changed while you were editing. Saving would undo that change.
          <div className="mt-2 flex gap-2">
            <Button size="xs" onClick={() => setDraft(id, { text: requirement.text.trimEnd(), base: requirement.text })}>Load the new text</Button>
            <Button size="xs" variant="ghost" onClick={() => setDraft(id, { ...draft, base: requirement.text })}>Keep my text</Button>
          </div>
        </Notice>
      )}
      <DraftForm
        id={id}
        label={`Text of ${requirement.name}`}
        saveLabel="Save to file"
        rows={Math.min(24, draft.text.split('\n').length + 1)}
        className="font-mono text-xs leading-5"
        original={requirement.text.trimEnd()}
        problem={changedMeanwhile ? 'Choose one of the versions above first.' : editProblem(draft.text, requirement.operation)}
        onSave={save}
      />
    </div>
  )
}
