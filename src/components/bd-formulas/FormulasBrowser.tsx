import { useState, useCallback, useEffect } from 'react'
import { commands, unwrap } from '../../ipc'
import { useActiveProject } from '../../hooks/useProject'
import { useViewFilters } from '../../hooks/useViewFilters'
import { NoMatches } from '../filters/NoMatches'
import { ViewFilterBar } from '../filters/ViewFilterBar'
import { PanelHeader } from '../shared/PanelHeader'
import { canStart, formulaFacts, formulaFilters } from './formulaFilters'
import { parseFormulaList } from './types'
import type { Formula } from './types'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ErrorState } from '../ui/ErrorState'
import { Icon } from '../ui/Icon'
import { TaskRowSkeleton } from '../ui/Skeleton'
import { StartFormulaDialog } from './StartFormulaDialog'
import { WorkflowPickerButton } from '../workflows/WorkflowPickerButton'

const DESCRIPTION = 'Templates for repeated work. Starting one creates its issues.'

// ── Formula Card ──────────────────────────────────────────────────────────────

function FormulaCard({ formula, onStart }: { formula: Formula; onStart: (name: string) => void }) {
  const startable = canStart(formula)
  return (
    <article
      data-formula={formula.name}
      className="flex items-start gap-3.5 rounded-lg border border-(--color-border) bg-(--color-surface) px-4 py-3.5 shadow-(--shadow-panel) transition-colors hover:border-(--color-border-strong)"
    >
      <span
        aria-hidden
        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-(--color-surface-hi) text-(--color-fg-muted)"
      >
        <Icon name={startable ? 'Workflow' : 'FlaskConical'} size="sm" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-mono text-sm font-medium text-(--color-fg) break-words">{formula.name}</p>
          {!startable && (
            <span className="rounded-sm bg-(--color-surface-hi) px-1.5 py-0.5 text-2xs font-medium text-(--color-fg-subtle)">
              Used by other formulas
            </span>
          )}
        </div>
        {formula.description && (
          <p className="mt-0.5 text-xs leading-5 text-(--color-fg-muted)">{formula.description}</p>
        )}
        <p className="mt-1.5 text-xs text-(--color-fg-subtle)">{formulaFacts(formula)}</p>
      </div>
      {startable && (
        <Button
          variant="primary"
          size="sm"
          leadingIcon={<Icon name="Play" size="sm" />}
          aria-label={`Start ${formula.name}`}
          onClick={() => onStart(formula.name)}
          className="shrink-0"
        >
          Start
        </Button>
      )}
    </article>
  )
}

// ── Main component ────────────────────────────────────────────────────────────

export function FormulasBrowser() {
  const project = useActiveProject()
  if (!project) {
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <PanelHeader title="Formulas" description={DESCRIPTION} help="beads.formulas" />
        <EmptyState
          icon={<Icon name="FolderOpen" size="lg" />}
          title="No project connected"
          description="Open a project first to browse its formulas."
        />
      </div>
    )
  }
  // The key drops the list, a running request and an open dialog of the previous project.
  return <ProjectFormulas key={project} project={project} />
}

function ProjectFormulas({ project }: { project: string }) {
  const [formulas, setFormulas] = useState<Formula[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [rawErrorOutput, setRawErrorOutput] = useState<string | null>(null)
  const [bdNotFound, setBdNotFound] = useState(false)
  const [starting, setStarting] = useState<string | null>(null)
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

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {starting && <StartFormulaDialog project={project} name={starting} onClose={() => setStarting(null)} />}

      <PanelHeader
        title="Formulas"
        description={DESCRIPTION}
        help="beads.formulas"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <WorkflowPickerButton project={project} initialScope="issue" size="xs" />
            <Button
              variant="secondary"
              size="xs"
              loading={isLoading}
              leadingIcon={<Icon name="RefreshCw" size="sm" />}
              onClick={() => { setHasLoaded(false) }}
            >
              {isLoading ? 'Loading…' : 'Refresh'}
            </Button>
          </div>
        )}
      />

      <ViewFilterBar view={view} />

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="mx-auto max-w-4xl">
          {isLoading ? (
            <div role="status" aria-label="Loading formulas" className="divide-y divide-(--color-border) overflow-hidden rounded-lg border border-(--color-border) bg-(--color-surface)">
              <TaskRowSkeleton />
              <TaskRowSkeleton />
              <TaskRowSkeleton />
            </div>
          ) : bdNotFound ? (
            <ErrorState
              title="bd CLI not configured"
              description="The bd command was not found on PATH."
              retry={() => { setHasLoaded(false) }}
            />
          ) : rawErrorOutput ? (
            <ErrorState
              title="Formula list unavailable"
              description="BeadSpec+ could not read the formulas for this project."
              details={rawErrorOutput}
              retry={() => { setHasLoaded(false) }}
            />
          ) : formulas.length === 0 ? (
            <EmptyState
              icon={<Icon name="Workflow" size="lg" />}
              title="No formulas available"
              description="Formulas will appear here when your project has any configured."
            />
          ) : view.rows.length === 0 ? (
            <NoMatches view={view} />
          ) : (
            <div className="space-y-2.5">
              {view.rows.map(formula => (
                <FormulaCard key={formula.name} formula={formula} onStart={setStarting} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
