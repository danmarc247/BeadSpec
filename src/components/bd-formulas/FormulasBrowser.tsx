import { useState, useCallback, useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { commands, unwrap } from '../../ipc'
import { invalidateProjectData } from '../../hooks/projectInvalidation'
import { useActiveProject } from '../../hooks/useProject'
import { useViewFilters } from '../../hooks/useViewFilters'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { TextWithIssues } from '../shared/TextWithIssues'
import { formulaFacts, formulaFilters } from './formulaFilters'
import { parseFormulaList } from './types'
import type { Formula } from './types'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { PourConfirmDialog } from './PourConfirmDialog'
import { HelpLink } from '../help/HelpLink'

// ── Types ─────────────────────────────────────────────────────────────────────

interface CommandOutput {
  stdout: string
  stderr: string
  exit_code: number
}

interface PourResult {
  output: CommandOutput
  formulaName: string
}

// ── Formula Card ──────────────────────────────────────────────────────────────

interface FormulaCardProps {
  formula: Formula
  isPouring: boolean
  pourResult: PourResult | null
  onPour: (name: string) => void
}

function FormulaCard({ formula, isPouring, pourResult, onPour }: FormulaCardProps) {
  const ownResult = pourResult?.formulaName === formula.name ? pourResult : null
  const succeeded = ownResult && ownResult.output.exit_code === 0
  const failed = ownResult && ownResult.output.exit_code !== 0
  const combinedOutput = ownResult
    ? [ownResult.output.stdout, ownResult.output.stderr].filter(Boolean).join('\n').trim()
    : null

  return (
    <div data-formula={formula.name} className="border border-(--color-border) rounded-lg bg-(--color-surface) overflow-hidden">
      <div className="px-4 py-3 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-(--color-fg) font-mono">{formula.name}</p>
          {formula.description && (
            <p className="text-xs text-(--color-fg-muted) mt-0.5 leading-4">{formula.description}</p>
          )}
          <p className="text-xs text-(--color-fg-muted) mt-1.5">{formulaFacts(formula)}</p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => onPour(formula.name)}
          disabled={isPouring}
          className="shrink-0 border-(--color-accent) bg-(--color-accent)/10 px-3 hover:bg-(--color-accent)/20"
        >
          {isPouring && ownResult === null ? 'Waiting…' : 'Pour'}
        </Button>
      </div>

      {/* Pour output */}
      {ownResult && combinedOutput && (
        <div className={[
          'px-4 py-3 border-t',
          failed ? 'border-(--color-danger)/40 bg-(--color-danger-subtle)' : 'border-(--color-border) bg-(--color-bg)',
        ].join(' ')}>
          {failed && (
            <div className="flex items-center gap-1.5 mb-2">
              <Icon name="X" size="sm" className="flex-shrink-0 text-(--color-danger-fg)" />
              <span className="text-2xs text-(--color-danger-fg) font-medium">Pour failed (exit {ownResult.output.exit_code})</span>
            </div>
          )}
          {succeeded && (
            <div className="flex items-center gap-1.5 mb-2">
              <Icon name="Check" size="sm" className="flex-shrink-0 text-(--color-success-fg)" />
              <span className="text-2xs text-(--color-success-fg) font-medium">Pour succeeded</span>
            </div>
          )}
          <pre className="text-xs text-(--color-fg-muted) whitespace-pre-wrap font-mono leading-5 max-h-48 overflow-y-auto">
            <TextWithIssues>{combinedOutput}</TextWithIssues>
          </pre>
        </div>
      )}
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export function FormulasBrowser() {
  const project = useActiveProject()
  if (!project) {
    return (
      <div className="h-full flex items-center justify-center">
        <p className="text-(--color-fg-muted) text-sm">No project connected. Open a project first.</p>
      </div>
    )
  }
  // The key drops the list, a running request and an open dialog of the previous project.
  return <ProjectFormulas key={project} project={project} />
}

function ProjectFormulas({ project }: { project: string }) {
  const queryClient = useQueryClient()
  const [formulas, setFormulas] = useState<Formula[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [rawErrorOutput, setRawErrorOutput] = useState<string | null>(null)
  const [bdNotFound, setBdNotFound] = useState(false)
  const [isPouring, setIsPouring] = useState(false)
  const [pendingPour, setPendingPour] = useState<string | null>(null)
  const [pourResult, setPourResult] = useState<PourResult | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)
  const view = useViewFilters('formulas', formulaFilters, formulas)

  const loadFormulas = useCallback(async () => {
    setIsLoading(true)
    setRawErrorOutput(null)
    setBdNotFound(false)
    setFormulas([])

    try {
      const stdout = await unwrap(commands.bdFormulaList(project))
      const { formulas: parsed, parseError: pe } = parseFormulaList(stdout, project)
      setFormulas(parsed)
      if (pe) {
        setRawErrorOutput(stdout || 'Could not parse formula list JSON')
      }
    } catch (err) {
      const msg = typeof err === 'string' ? err : 'Unknown error'
      if (msg.includes('bd CLI not found') || msg.includes('project_not_connected')) {
        setBdNotFound(true)
      } else {
        setRawErrorOutput(msg)
      }
    }

    setIsLoading(false)
    setHasLoaded(true)
  }, [project])

  // Load on mount / project change
  useEffect(() => {
    if (!hasLoaded) {
      loadFormulas()
    }
  }, [hasLoaded, loadFormulas])

  const handlePourRequest = useCallback((name: string) => {
    setPendingPour(name)
    setPourResult(null)
  }, [])

  const handlePourConfirm = useCallback(async () => {
    if (!pendingPour) return
    const name = pendingPour
    setPendingPour(null)
    setIsPouring(true)

    try {
      const stdout = await unwrap(commands.bdFormulaPour(project, name))
      const output: CommandOutput = { stdout, stderr: '', exit_code: 0 }
      setPourResult({ output, formulaName: name })
      void invalidateProjectData(queryClient, project)
    } catch (err) {
      const msg = typeof err === 'string' ? err : 'Unknown error'
      setPourResult({
        formulaName: name,
        output: { stdout: '', stderr: msg, exit_code: -1 },
      })
    }

    setIsPouring(false)
  }, [project, pendingPour, queryClient])

  const handlePourCancel = useCallback(() => {
    setPendingPour(null)
  }, [])

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Confirmation dialog */}
      {pendingPour && (
        <PourConfirmDialog
          formulaName={pendingPour}
          onConfirm={handlePourConfirm}
          onCancel={handlePourCancel}
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-(--color-border) flex-shrink-0">
        <div>
          <div className="flex items-center gap-1">
            <h2 className="text-base font-semibold text-(--color-fg)">Formulas</h2>
            <HelpLink topic="beads.formulas" />
          </div>
          <p className="text-xs text-(--color-fg-muted) mt-0.5">Pour bd formulas into the connected project</p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          onClick={() => { setHasLoaded(false) }}
          disabled={isLoading}
          className={[
            'px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors',
            isLoading
              ? 'bg-(--color-surface-hi) text-(--color-fg-subtle) border-(--color-border-strong) cursor-not-allowed'
              : 'bg-(--color-surface-hi) text-(--color-fg-muted) border-(--color-border-strong) hover:bg-(--color-surface-hi) hover:text-(--color-fg)',
          ].join(' ')}
        >
          {isLoading ? 'Loading…' : 'Refresh'}
        </Button>
      </div>

      <ViewFilterBar view={view} />

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <span className="w-5 h-5 rounded-full border-2 border-(--color-accent) border-t-transparent animate-spin block" />
          </div>
        ) : bdNotFound ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="w-12 h-12 rounded-full bg-(--color-warning-subtle) border border-(--color-warning)/40 flex items-center justify-center">
              <Icon name="TriangleAlert" size="lg" className="text-(--color-warning)" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-(--color-fg)">bd CLI not configured</p>
              <p className="text-xs text-(--color-fg-subtle) mt-1 max-w-xs">
                The <code className="font-mono bg-(--color-surface-hi) px-1 rounded">bd</code> command was not found on PATH.
              </p>
            </div>
          </div>
        ) : rawErrorOutput ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-4 py-3 bg-(--color-danger-subtle) border border-(--color-danger)/40 rounded-lg">
              <Icon name="X" size="md" className="flex-shrink-0 text-(--color-danger-fg)" />
              <span className="text-xs text-(--color-danger-fg) font-medium">Formula list unavailable</span>
            </div>
            <pre className="text-xs text-(--color-fg-muted) whitespace-pre-wrap font-mono bg-(--color-surface) border border-(--color-border) rounded-lg p-4 max-h-48 overflow-y-auto">
              {rawErrorOutput}
            </pre>
          </div>
        ) : formulas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2">
            <p className="text-sm text-(--color-fg-muted)">No formulas available</p>
            <p className="text-xs text-(--color-fg-subtle)">
              Formulas will appear here when your project has any configured.
            </p>
          </div>
        ) : view.rows.length === 0 ? (
          <NoMatches view={view} />
        ) : (
          <div className="space-y-2">
            {view.rows.map(formula => (
              <FormulaCard
                key={formula.name}
                formula={formula}
                isPouring={isPouring}
                pourResult={pourResult}
                onPour={handlePourRequest}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
