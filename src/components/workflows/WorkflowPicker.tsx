import { useMemo, useState } from 'react'
import { cn } from '../../lib/cn'
import {
  BRAINSTORMING_MODES,
  DRAIN_POLICIES,
  INTERACTION_MODES,
  REQUIRED_CHECK_PATHS,
  REVIEW_MODES,
  WORKFLOW_PACKS,
  defaultWorkflowSettings,
  evaluateProjectSetup,
  resolveWorkflowFormula,
  validateWorkflowSettings,
  visibleExtraFormulas,
  type BrainstormingApprovalMode,
  type DrainPolicy,
  type InteractionMode,
  type ReviewMode,
  type WorkflowPack,
  type WorkflowScope,
  type WorkflowSettings,
} from '../../lib/workflows/catalogue'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Field, TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { useToastStore } from '../ui/useToast'

export interface ConfirmedWorkflowSelection {
  packId: string
  packName: string
  formula: string
  scope: WorkflowScope
  settings: WorkflowSettings
}

export interface WorkflowPickerProps {
  project: string
  initialScope?: WorkflowScope
  subjectLabel?: string
  /** Optional initial present paths for testing or host integration. Never modified without explicit confirmation. */
  initialPresentPaths?: readonly string[]
  /** Optional handler invoked only after the user explicitly confirms adding missing check files. */
  onInstallCheckFiles?: (project: string, paths: readonly string[]) => Promise<void> | void
  onConfirm?: (selection: ConfirmedWorkflowSelection) => void
  onClose: () => void
}

const SCOPE_OPTIONS: ReadonlyArray<{ id: WorkflowScope; label: string }> = [
  { id: 'issue', label: 'One issue' },
  { id: 'change', label: 'OpenSpec change' },
  { id: 'scratch', label: 'From scratch' },
]

const selectClass = 'h-8 w-full rounded-md border border-(--color-border-control) bg-(--color-bg) px-2.5 text-xs text-(--color-fg) focus:outline-none focus:ring-1 focus:ring-(--color-accent)'

/** Per-project in-memory record of check files added during this session (e.g. demo mode). */
const sessionPresentPaths = new Map<string, Set<string>>()

export function resetWorkflowSetupState() {
  sessionPresentPaths.clear()
}

export function WorkflowPicker({
  project,
  initialScope = 'issue',
  subjectLabel,
  initialPresentPaths,
  onInstallCheckFiles,
  onConfirm,
  onClose,
}: WorkflowPickerProps) {
  const [scope, setScope] = useState<WorkflowScope>(initialScope)
  const [selectedPackId, setSelectedPackId] = useState<string>(WORKFLOW_PACKS[0].id)
  const pack: WorkflowPack = WORKFLOW_PACKS.find(item => item.id === selectedPackId) ?? WORKFLOW_PACKS[0]
  const [chosenExtraFormula, setChosenExtraFormula] = useState<string>('')
  const [settings, setSettings] = useState<WorkflowSettings>(() => defaultWorkflowSettings(WORKFLOW_PACKS[0]))
  const [presentPaths, setPresentPaths] = useState<ReadonlySet<string>>(() => {
    const existing = new Set(initialPresentPaths ?? [])
    const remembered = sessionPresentPaths.get(project)
    if (remembered) for (const path of remembered) existing.add(path)
    return existing
  })
  const [askingInstall, setAskingInstall] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)

  const extraFormulas = useMemo(() => visibleExtraFormulas(pack), [pack])
  const formula = resolveWorkflowFormula(
    pack,
    scope,
    extraFormulas.some(option => option.name === chosenExtraFormula) ? chosenExtraFormula : undefined,
  )
  const selectedExtra = extraFormulas.find(option => option.name === formula)
  const setup = useMemo(() => evaluateProjectSetup(pack, presentPaths), [pack, presentPaths])
  const errors = useMemo(() => validateWorkflowSettings(pack, scope, settings), [pack, scope, settings])

  const selectPack = (next: WorkflowPack) => {
    setSelectedPackId(next.id)
    setChosenExtraFormula('')
    setSettings(defaultWorkflowSettings(next))
    setAskingInstall(false)
    setInstallError(null)
  }

  const confirmInstallCheckFiles = async () => {
    const missingPaths = setup.missing.map(item => item.path)
    setInstalling(true)
    setInstallError(null)
    try {
      await onInstallCheckFiles?.(project, missingPaths)
      const next = new Set(presentPaths)
      for (const path of missingPaths) next.add(path)
      setPresentPaths(next)
      sessionPresentPaths.set(project, next)
      setAskingInstall(false)
      useToastStore.getState().add({
        message: `Added workflow check files (${missingPaths.join(', ')}).`,
        duration: 6_000,
      })
    } catch (error) {
      setInstallError(error instanceof Error ? error.message : String(error))
    } finally {
      setInstalling(false)
    }
  }

  const handleConfirm = () => {
    if (errors.length > 0 || !setup.ready) return
    const selection: ConfirmedWorkflowSelection = {
      packId: pack.id,
      packName: pack.name,
      formula,
      scope,
      settings,
    }
    onConfirm?.(selection)
    useToastStore.getState().add({
      message: `Selected ${pack.name} (${formula}).`,
      duration: 6_000,
    })
    onClose()
  }

  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !installing) onClose() }}>
      <Dialog.Content
        data-tour="workflow-picker"
        aria-describedby={undefined}
        className="max-w-3xl"
      >
        <Dialog.Header>Choose how work is done</Dialog.Header>

        <div className="@container min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm text-(--color-fg)">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-(--color-fg-muted)">
              Pick a workflow method for {subjectLabel ? <strong className="text-(--color-fg)">{subjectLabel}</strong> : 'this project'}. Settings are validated before launch.
            </p>
            <div role="group" aria-label="Workflow scope" className="flex flex-wrap gap-1">
              {SCOPE_OPTIONS.map(option => (
                <Button
                  key={option.id}
                  size="xs"
                  variant={scope === option.id ? 'secondary' : 'ghost'}
                  aria-pressed={scope === option.id}
                  onClick={() => setScope(option.id)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
            <div role="radiogroup" aria-label="Workflow methods" className="space-y-1.5">
              {WORKFLOW_PACKS.map(item => {
                const selected = item.id === pack.id
                return (
                  <Button
                    key={item.id}
                    variant="ghost"
                    size="md"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => selectPack(item)}
                    className={cn(
                      'h-auto w-full flex-col items-stretch justify-start rounded-md border px-3 py-2.5 text-left font-normal whitespace-normal transition-colors',
                      selected
                        ? 'border-(--color-accent) bg-(--color-accent)/10 text-(--color-fg)'
                        : 'border-(--color-border) bg-(--color-surface) text-(--color-fg-muted) hover:border-(--color-border-strong) hover:text-(--color-fg)',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-medium text-(--color-fg)">{item.name}</span>
                      <span className="text-xs text-(--color-fg-subtle)">{item.shortLabel}</span>
                    </div>
                    <p className="mt-1 text-xs text-(--color-fg-muted)">{item.description}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {item.tags.map(tag => (
                        <span key={tag} className="rounded bg-(--color-surface-hi) px-1.5 py-0.5 text-xs text-(--color-fg-muted)">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </Button>
                )
              })}
            </div>

            <div className="space-y-4 rounded-md border border-(--color-border) bg-(--color-surface) p-4">
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-(--color-fg)">{pack.name}</h3>
                  <code className="rounded bg-(--color-bg) px-1.5 py-0.5 font-mono text-xs text-(--color-fg-muted)">{formula}</code>
                </div>
                {pack.note && <p className="mt-1 text-xs text-(--color-fg-muted)">{pack.note}</p>}
              </div>

              {extraFormulas.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="workflow-pr-formula" className="block text-xs font-medium text-(--color-fg-muted)">
                    Formula
                  </label>
                  <select
                    id="workflow-pr-formula"
                    className={selectClass}
                    value={formula}
                    onChange={event => setChosenExtraFormula(event.target.value)}
                  >
                    {extraFormulas.map(option => (
                      <option key={option.name} value={option.name}>{option.label} ({option.name})</option>
                    ))}
                  </select>
                  {selectedExtra?.warning && (
                    <p className="text-xs text-(--color-warning-fg)">{selectedExtra.warning}</p>
                  )}
                </div>
              )}

              {/* Project setup check */}
              <section aria-label="Project setup check" className="space-y-2 rounded-md border border-(--color-border) bg-(--color-bg) p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-(--color-fg)">
                    <Icon name={setup.ready ? 'CheckCircle2' : 'AlertTriangle'} size="sm" className={setup.ready ? 'text-(--color-success)' : 'text-(--color-warning)'} />
                    Project setup check
                  </span>
                  <span className="text-xs text-(--color-fg-muted)">
                    {setup.ready ? 'Ready' : `${setup.missing.length} missing`}
                  </span>
                </div>

                {!pack.requiresCheckFiles ? (
                  <p className="text-xs text-(--color-fg-muted)">No extra check files are required in this project for {pack.name}.</p>
                ) : (
                  <>
                    <ul className="space-y-1 text-xs">
                      {setup.items.map(item => (
                        <li key={item.id} className="flex items-start justify-between gap-2">
                          <span className="min-w-0">
                            <code className="font-mono text-(--color-fg)">{item.path}</code>
                            <span className="ml-1.5 text-(--color-fg-muted)">{item.label}</span>
                          </span>
                          <span className={cn('shrink-0 font-medium', item.present ? 'text-(--color-success-fg)' : 'text-(--color-warning-fg)')}>
                            {item.present ? 'Present' : 'Missing'}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {!setup.ready && !askingInstall && (
                      <div className="pt-1">
                        <p className="mb-2 text-xs text-(--color-fg-muted)">
                          Method packs stop at the first document check when these folders are absent. BeadSpec+ does not add them without your confirmation.
                        </p>
                        <Button size="xs" variant="secondary" onClick={() => setAskingInstall(true)}>
                          Add check files…
                        </Button>
                      </div>
                    )}

                    {!setup.ready && askingInstall && (
                      <div role="region" aria-label="Confirm adding check files" className="space-y-2 rounded border border-(--color-border-strong) bg-(--color-surface) p-2.5 text-xs">
                        <p className="font-medium text-(--color-fg)">
                          Add {REQUIRED_CHECK_PATHS.filter(req => !presentPaths.has(req.path)).map(req => req.path).join(' and ')} to this project?
                        </p>
                        <p className="text-(--color-fg-muted)">
                          Files are copied from your local Gas City pack cache. Both folders sit inside the project tree.
                        </p>
                        {installError && <p role="alert" className="text-(--color-danger-fg)">{installError}</p>}
                        <div className="flex flex-wrap gap-2">
                          <Button size="xs" variant="primary" loading={installing} onClick={() => void confirmInstallCheckFiles()}>
                            Confirm adding files
                          </Button>
                          <Button size="xs" disabled={installing} onClick={() => setAskingInstall(false)}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* Settings */}
              <div className="grid gap-3 @sm:grid-cols-2">
                <div>
                  <label htmlFor="wf-interaction" className="mb-1 block text-xs font-medium text-(--color-fg-muted)">Interaction mode</label>
                  <select
                    id="wf-interaction"
                    className={selectClass}
                    value={settings.interactionMode}
                    onChange={event => setSettings(current => ({ ...current, interactionMode: event.target.value as InteractionMode }))}
                  >
                    {INTERACTION_MODES.map(mode => <option key={mode} value={mode}>{mode}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="wf-review" className="mb-1 block text-xs font-medium text-(--color-fg-muted)">Review mode</label>
                  <select
                    id="wf-review"
                    className={selectClass}
                    value={settings.reviewMode}
                    onChange={event => setSettings(current => ({ ...current, reviewMode: event.target.value as ReviewMode }))}
                  >
                    {REVIEW_MODES.map(mode => <option key={mode} value={mode}>{mode}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="wf-drain" className="mb-1 block text-xs font-medium text-(--color-fg-muted)">Drain policy</label>
                  <select
                    id="wf-drain"
                    className={selectClass}
                    value={settings.drainPolicy}
                    onChange={event => setSettings(current => ({ ...current, drainPolicy: event.target.value as DrainPolicy }))}
                  >
                    {DRAIN_POLICIES.map(policy => <option key={policy} value={policy}>{policy}</option>)}
                  </select>
                </div>
                {pack.hasBrainstormingMode && (
                  <div>
                    <label htmlFor="wf-brainstorm" className="mb-1 block text-xs font-medium text-(--color-fg-muted)">Brainstorming approval</label>
                    <select
                      id="wf-brainstorm"
                      className={selectClass}
                      value={settings.brainstormingApprovalMode}
                      onChange={event => setSettings(current => ({ ...current, brainstormingApprovalMode: event.target.value as BrainstormingApprovalMode }))}
                    >
                      {BRAINSTORMING_MODES.map(mode => <option key={mode} value={mode}>{mode}</option>)}
                    </select>
                  </div>
                )}
              </div>

              {scope === 'scratch' && pack.id !== 'pr-pipeline' && (
                <Field id="wf-artifact-root" label="Artifact folder">
                  <TextInput
                    id="wf-artifact-root"
                    value={settings.artifactRoot}
                    onChange={event => setSettings(current => ({ ...current, artifactRoot: event.target.value }))}
                    placeholder="plans/my-change/build"
                  />
                </Field>
              )}

              <div className="flex flex-wrap gap-4 text-xs text-(--color-fg-muted)">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={settings.push}
                    onChange={event => setSettings(current => ({ ...current, push: event.target.checked }))}
                    className="h-3.5 w-3.5 accent-(--color-accent)"
                  />
                  Push branch on finish
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={settings.openPr}
                    onChange={event => setSettings(current => ({ ...current, openPr: event.target.checked }))}
                    className="h-3.5 w-3.5 accent-(--color-accent)"
                  />
                  Open pull request on finish
                </label>
              </div>

              {errors.length > 0 && (
                <ul role="alert" className="space-y-1 text-xs text-(--color-danger-fg)">
                  {errors.map(error => <li key={error}>{error}</li>)}
                </ul>
              )}
            </div>
          </div>
        </div>

        <Dialog.Footer>
          <Button disabled={installing} onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!setup.ready || errors.length > 0 || installing}
            onClick={handleConfirm}
          >
            Use workflow
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
