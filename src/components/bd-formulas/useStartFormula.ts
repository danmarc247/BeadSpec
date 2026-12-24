import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FormulaVariable, StartedFormula } from '../../bindings'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { contextLabels, isAnswerLost, type SaveProblem } from '../../hooks/useIssueForm'
import { useDebounced } from '../../hooks/useIssueSearch'
import { useWorkspaceContext } from '../../hooks/useProject'
import { commands, unwrap } from '../../ipc'
import { errorMessage } from '../../lib/errorMessage'
import { useTextDraft } from '../../stores/textDrafts'
import { startValues, valueProblem, type FormulaValues } from './formulaForm'

/** Longer than a pause between two letters: every preview starts bd. */
const PREVIEW_DELAY = 350
const NO_VARIABLES: FormulaVariable[] = []

function parseDraft(text: string): FormulaValues {
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null
      ? Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : {}
  } catch {
    return {}
  }
}

/** Reads the variables of a formula, checks the values, asks bd for a preview and starts it once. */
export function useStartFormula(project: string, name: string) {
  const client = useQueryClient()
  const [draft, setDraft] = useTextDraft(`formula\n${project}\n${name}`)
  const labels = contextLabels(useWorkspaceContext())
  const [starting, setStarting] = useState(false)
  const [started, setStarted] = useState<StartedFormula | null>(null)
  const [failure, setFailure] = useState<SaveProblem | null>(null)
  const busy = useRef(false)

  const form = useQuery({
    // The file may have changed since the last time, so nothing is kept.
    queryKey: ['formula-form', project, name], queryFn: () => unwrap(commands.readFormula(project, name)),
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
  })
  const variables = form.data?.variables ?? NO_VARIABLES
  const values = useMemo(() => startValues(variables, parseDraft(draft)), [variables, draft])
  const problems = Object.fromEntries(variables.flatMap(variable => {
    const problem = valueProblem(variable, values[variable.name])
    return problem ? [[variable.name, problem]] : []
  }))
  const complete = form.data !== undefined && Object.keys(problems).length === 0

  const answers = JSON.stringify(variables.map(({ name: variable, kind }) => ({
    name: variable, value: kind === 'number' ? values[variable].trim() : values[variable],
  })))
  const settled = useDebounced(answers, PREVIEW_DELAY)
  const ready = complete && settled === answers
  const preview = useQuery({
    queryKey: ['formula-preview', project, name, answers],
    queryFn: () => unwrap(commands.previewFormula(project, name, JSON.parse(answers))),
    enabled: ready && started === null, gcTime: 0, staleTime: Infinity, retry: false,
  })
  /** Set only while it belongs to the values in the form. */
  const plan = ready && !preview.isFetching ? preview.data ?? null : null

  const start = async () => {
    // State is too late for a second Enter in the same moment.
    if (busy.current || !plan) return
    busy.current = true
    setStarting(true)
    setFailure(null)
    try {
      setStarted(await unwrap(commands.startFormula(project, name, JSON.parse(answers), labels)))
      setDraft('')
    } catch (error) {
      const message = errorMessage(error)
      setFailure({ message, mayExist: isAnswerLost(message) })
    } finally {
      busy.current = false
      setStarting(false)
      void invalidateProjectData(client, project)
    }
  }

  return {
    form, variables, values, problems, complete, plan,
    previewError: ready && !preview.isFetching ? preview.error : null,
    retryPreview: () => void preview.refetch(),
    edit: (variable: string, value: string) => { setFailure(null); setDraft(JSON.stringify({ ...values, [variable]: value })) },
    start, starting, started, failure,
  }
}
