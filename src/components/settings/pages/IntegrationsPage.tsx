import { useCallback, useId, useMemo, useState } from 'react'
import type { ExtensionActionKind, ExtensionActionResult } from '../../../bindings'
import { useSettings } from '../../../contexts/SettingsContext'
import { useActiveProject } from '../../../hooks/useProject'
import { useProjectIntegrations } from '../../../hooks/useProjectIntegrations'
import { useIsViewOnly } from '../../../hooks/useProjectPermission'
import { commands, unwrap } from '../../../ipc'
import { cn } from '../../../lib/cn'
import { errorMessage } from '../../../lib/errorMessage'
import {
  ECOSYSTEM_LABELS,
  EXTENSION_CATALOGUE,
  EXTENSION_ECOSYSTEMS,
  extensionIntegrationId,
  filterExtensions,
  type ExtensionEcosystem,
  type ExtensionEntry,
} from '../../../lib/extensions/catalogue'
import {
  getGlobalIntegrationEnabled,
  getIntegrationOverride,
  INTEGRATION_IDS,
  VIEW_ONLY_EXPLANATION,
  type IntegrationId,
  type IntegrationOverrideMode,
} from '../../../lib/projectGovernance'
import {
  INTEGRATION_META,
  isExtensionEnabledForProject,
  updateProjectExtensionEnabled,
  updateProjectIntegrationOverride,
} from '../projectGovernanceSettings'
import { projectBaseName, projectOriginTag } from '../../../lib/projectPath'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { DEFAULT_TRACKER_SETTINGS, useTrackerSettingsStore } from '../../../stores/trackerSettings'
import { ExternalLink } from '../../agent-environments/SupportTable'
import { CommandText } from '../../tools/parts'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Choice } from '../../ui/Choice'
import { Dialog } from '../../ui/Dialog'
import { TextInput } from '../../ui/Field'
import { Icon } from '../../ui/Icon'
import { Switch } from '../../ui/Switch'
import { Options } from '../parts'

const OVERRIDE_OPTIONS: ReadonlyArray<{ value: IntegrationOverrideMode; label: string }> = [
  { value: 'inherit', label: 'Inherit' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

const ECOSYSTEM_FILTER_OPTIONS: ReadonlyArray<{ value: ExtensionEcosystem | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  ...EXTENSION_ECOSYSTEMS.map(ecosystem => ({ value: ecosystem, label: ECOSYSTEM_LABELS[ecosystem] })),
]

export function IntegrationsPage() {
  const project = useActiveProject()
  const { settings, updateSettings } = useSettings()
  const enableOpenSpec = useModuleSettingsStore(s => s.enableOpenSpec)
  const enableGasCity = useModuleSettingsStore(s => s.enableGasCity)
  const enableGitCodeViews = useModuleSettingsStore(s => s.enableGitCodeViews)
  const trackerEnabled = useTrackerSettingsStore(
    ({ projects }) => (project ? projects[project]?.enabled : undefined) ?? DEFAULT_TRACKER_SETTINGS.enabled,
  )
  const modules = useMemo(
    () => ({ enableOpenSpec, enableGasCity, enableGitCodeViews }),
    [enableOpenSpec, enableGasCity, enableGitCodeViews],
  )
  const effectiveIntegrations = useProjectIntegrations(project)
  const globalState = useMemo(
    () =>
      Object.fromEntries(
        INTEGRATION_IDS.map(id => [id, getGlobalIntegrationEnabled(settings, id, modules, trackerEnabled)]),
      ) as Record<IntegrationId, boolean>,
    [settings, modules, trackerEnabled],
  )
  const overrides = useMemo(
    () =>
      Object.fromEntries(
        INTEGRATION_IDS.map(id => [id, getIntegrationOverride(settings, project, id)]),
      ) as Record<IntegrationId, IntegrationOverrideMode>,
    [settings, project],
  )
  const hasOverrides = INTEGRATION_IDS.some(id => overrides[id] !== 'inherit')
  const setOverride = useCallback(
    (id: IntegrationId, mode: IntegrationOverrideMode) => {
      if (!project) return
      updateSettings({
        projectIntegrations: updateProjectIntegrationOverride(settings.projectIntegrations, project, id, mode),
      })
    },
    [project, settings.projectIntegrations, updateSettings],
  )
  const resetOverrides = useCallback(() => {
    if (!project) return
    const next = { ...settings.projectIntegrations }
    delete next[project]
    updateSettings({ projectIntegrations: next })
  }, [project, settings.projectIntegrations, updateSettings])
  const isExtensionEnabled = useCallback(
    (extensionId: string, requiredIntegration: IntegrationId | null) =>
      isExtensionEnabledForProject(settings, project, extensionId, requiredIntegration, modules, trackerEnabled),
    [settings, project, modules, trackerEnabled],
  )
  const setExtensionEnabled = useCallback(
    (extensionId: string, enabled: boolean) => {
      if (!project) return
      updateSettings({
        projectExtensions: updateProjectExtensionEnabled(settings.projectExtensions, project, extensionId, enabled),
      })
    },
    [project, settings.projectExtensions, updateSettings],
  )
  const integrations = {
    ...effectiveIntegrations,
    globalState,
    overrides,
    hasOverrides,
    setOverride,
    resetOverrides,
    isExtensionEnabled,
    setExtensionEnabled,
  }
  const isViewOnly = useIsViewOnly(project)
  const [ecosystem, setEcosystem] = useState<ExtensionEcosystem | 'all'>('all')
  const [query, setQuery] = useState('')
  const [installedIds, setInstalledIds] = useState<Record<string, boolean>>({})
  const [results, setResults] = useState<Record<string, ExtensionActionResult>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<{ entry: ExtensionEntry; action: ExtensionActionKind } | null>(null)
  const [running, setRunning] = useState(false)
  const [acceptedLicence, setAcceptedLicence] = useState(false)
  const filterGroupName = useId()

  const projectName = project ? projectBaseName(project) : null
  const originTag = project ? projectOriginTag(project) : null

  const filteredExtensions = useMemo(
    () => filterExtensions(EXTENSION_CATALOGUE, ecosystem, query),
    [ecosystem, query],
  )

  const openConfirm = (entry: ExtensionEntry, action: ExtensionActionKind) => {
    setAcceptedLicence(false)
    setPending({ entry, action })
  }

  const runConfirmed = async () => {
    if (!pending || !project || isViewOnly) return
    const { entry, action } = pending
    const command = action === 'install' ? entry.installCommand ?? '' : entry.removeCommand ?? ''
    setRunning(true)
    setErrors(prev => {
      const next = { ...prev }
      delete next[entry.id]
      return next
    })
    try {
      const result = await unwrap(commands.runExtensionAction(project, entry.id, action, command))
      setResults(prev => ({ ...prev, [entry.id]: result }))
      if (result.outcome === 'succeeded') {
        setInstalledIds(prev => ({ ...prev, [entry.id]: action === 'install' }))
      }
      setPending(null)
    } catch (error) {
      setErrors(prev => ({ ...prev, [entry.id]: errorMessage(error) }))
      setPending(null)
    } finally {
      setRunning(false)
    }
  }

  return (
    <>
      <section
        data-setting="Project integrations"
        data-testid="project-integrations-section"
        className="@container flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-medium text-(--color-fg)">Project integrations</h4>
            {projectName && (
              <Badge variant="default" data-testid="integrations-active-project">
                {projectName}
              </Badge>
            )}
            {originTag && <Badge variant="muted">{originTag}</Badge>}
          </div>
          {project && integrations.hasOverrides && (
            <Button variant="link" size="xs" onClick={integrations.resetOverrides}>
              Reset project overrides
            </Button>
          )}
        </div>
        <p className="text-xs text-(--color-fg-muted)">
          Override global integration switches for this project only. Turning an integration off hides its tabs,
          badges and background calls here while leaving other projects unchanged.
        </p>

        {!project ? (
          <p className="rounded-lg border border-(--color-border) bg-(--color-surface) px-4 py-3 text-sm text-(--color-fg-muted)">
            Open a project to override integrations for it.
          </p>
        ) : (
          <div className="divide-y divide-(--color-border) rounded-lg border border-transparent bg-(--color-surface) shadow-(--shadow-panel)">
            {INTEGRATION_META.map(meta => {
              const effective = integrations[meta.id]
              const globalOn = integrations.globalState[meta.id]
              const override = integrations.overrides[meta.id]
              return (
                <div
                  key={meta.id}
                  data-testid={`project-integration-${meta.id}`}
                  className="flex flex-col gap-2 px-4 py-3 @compact:flex-row @compact:items-center @compact:justify-between @compact:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-(--color-fg)">{meta.label}</span>
                      <Badge variant={effective ? 'success' : 'muted'}>{effective ? 'On' : 'Off'}</Badge>
                      <span className="text-2xs text-(--color-fg-subtle)">
                        Global: {globalOn ? 'On' : 'Off'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-pretty text-(--color-fg-muted)">{meta.description}</p>
                  </div>
                  <Options
                    label={`${meta.label} override for ${projectName}`}
                    options={OVERRIDE_OPTIONS}
                    value={override}
                    onChange={mode => integrations.setOverride(meta.id, mode)}
                  />
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section
        data-setting="Extensions"
        data-testid="extensions-catalogue-section"
        className="@container flex flex-col gap-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-medium text-(--color-fg)">Extensions</h4>
          <span className="text-xs text-(--color-fg-subtle) tabular-nums" data-testid="extensions-count">
            {filteredExtensions.length} of {EXTENSION_CATALOGUE.length}
          </span>
        </div>
        <p className="text-xs text-(--color-fg-muted)">
          Curated extensions for Beads, OpenSpec, Gas City and GitNexus. Every extension starts off per project.
          BeadSpec+ shows the licence, access scope and exact commands before confirmation.
        </p>

        <div className="flex flex-col gap-2 @compact:flex-row @compact:items-center @compact:justify-between">
          <div
            role="radiogroup"
            aria-label="Filter extensions by ecosystem"
            className="flex flex-wrap gap-1 rounded-md bg-(--color-surface) p-1"
          >
            {ECOSYSTEM_FILTER_OPTIONS.map(option => (
              <Choice
                key={option.value}
                name={filterGroupName}
                value={option.value}
                checked={ecosystem === option.value}
                mark={false}
                onChoose={() => setEcosystem(option.value)}
                className={cn(
                  'justify-center rounded-sm bg-transparent px-2.5 py-1 text-xs',
                  ecosystem === option.value
                    ? 'bg-(--color-accent-subtle) font-medium text-(--color-fg)'
                    : 'text-(--color-fg-muted) ring-transparent',
                )}
              >
                {option.label}
              </Choice>
            ))}
          </div>
          <TextInput
            type="search"
            aria-label="Search extensions"
            placeholder="Filter extensions…"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="@compact:w-52"
          />
        </div>

        {filteredExtensions.length === 0 ? (
          <p className="rounded-lg border border-(--color-border) bg-(--color-surface) px-4 py-3 text-sm text-(--color-fg-muted)">
            No curated extensions match this filter.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {filteredExtensions.map(entry => {
              const requiredIntegration = extensionIntegrationId(entry.ecosystem)
              const parentOn = requiredIntegration ? integrations[requiredIntegration] : true
              const enabledForProject = integrations.isExtensionEnabled(entry.id, requiredIntegration)
              const isInstalled = installedIds[entry.id] === true
              const actionResult = results[entry.id]
              const actionError = errors[entry.id]

              return (
                <article
                  key={entry.id}
                  data-testid={`extension-card-${entry.id}`}
                  className="flex flex-col gap-2.5 rounded-lg border border-(--color-border) bg-(--color-surface) p-4"
                >
                  <div className="flex flex-col gap-2 @compact:flex-row @compact:items-start @compact:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h5 className="text-sm font-medium text-(--color-fg)">{entry.name}</h5>
                        <Badge variant="default">{ECOSYSTEM_LABELS[entry.ecosystem]}</Badge>
                        <Badge variant={entry.kind === 'installable' ? 'info' : 'muted'}>
                          {entry.kind === 'installable' ? 'Installable' : 'Link only'}
                        </Badge>
                        {entry.level === 'advanced' && <Badge variant="warning">Advanced</Badge>}
                        {isInstalled && <Badge variant="success">Installed</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-pretty text-(--color-fg)">{entry.summary}</p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {entry.kind === 'installable' ? (
                        <>
                          <div className="flex items-center gap-1.5">
                            <span className="text-2xs text-(--color-fg-muted)">Project</span>
                            <Switch
                              label={`Enable ${entry.name} for this project`}
                              checked={enabledForProject}
                              locked={!project || !parentOn}
                              onChange={checked => integrations.setExtensionEnabled(entry.id, checked)}
                            />
                          </div>
                          {isInstalled ? (
                            <Button
                              variant="secondary"
                              size="xs"
                              disabled={!project}
                              aria-label={`Remove ${entry.name}`}
                              onClick={() => openConfirm(entry, 'remove')}
                            >
                              Remove…
                            </Button>
                          ) : (
                            <Button
                              variant="primary"
                              size="xs"
                              disabled={!project}
                              aria-label={`Install ${entry.name}`}
                              onClick={() => openConfirm(entry, 'install')}
                            >
                              Install…
                            </Button>
                          )}
                        </>
                      ) : (
                        <ExternalLink label="Homepage" url={entry.homepage} />
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-(--color-fg-subtle)">
                    <span>Licence: {entry.licence}</span>
                    <span>Verified: {entry.lastVerified}</span>
                    {entry.pinnedVersion && <span>Pin: {entry.pinnedVersion}</span>}
                    {entry.kind === 'installable' && <ExternalLink label="Homepage" url={entry.homepage} />}
                  </div>

                  {entry.licenceNotice && (
                    <p
                      data-testid={`extension-licence-notice-${entry.id}`}
                      className="flex items-start gap-1.5 rounded-md border border-(--color-border) bg-(--color-warning-subtle) px-2.5 py-1.5 text-xs text-(--color-warning-fg)"
                    >
                      <Icon name="TriangleAlert" size="sm" className="mt-0.5 shrink-0" />
                      <span>{entry.licenceNotice}</span>
                    </p>
                  )}

                  <p className="text-xs text-pretty text-(--color-fg-muted)">
                    <span className="font-medium text-(--color-fg)">Access: </span>
                    {entry.accessScope}
                  </p>

                  {entry.limits && (
                    <p className="text-2xs text-pretty text-(--color-fg-subtle)">{entry.limits}</p>
                  )}
                  {entry.linkOnlyReason && (
                    <p className="text-2xs text-pretty text-(--color-fg-subtle)">{entry.linkOnlyReason}</p>
                  )}
                  {entry.kind === 'installable' && project && !parentOn && (
                    <p className="text-2xs text-(--color-fg-subtle)">
                      {ECOSYSTEM_LABELS[entry.ecosystem]} is off for this project. Enable it above to turn this extension on.
                    </p>
                  )}

                  {actionError && (
                    <div
                      role="alert"
                      className="flex items-start justify-between gap-2 rounded-md border border-(--color-border) bg-(--color-danger-subtle) px-2.5 py-1.5 text-xs text-(--color-danger-fg)"
                    >
                      <span>{actionError}</span>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label="Dismiss error"
                        onClick={() => setErrors(prev => {
                          const next = { ...prev }
                          delete next[entry.id]
                          return next
                        })}
                      >
                        <Icon name="X" size="sm" />
                      </Button>
                    </div>
                  )}

                  {actionResult && (
                    <div
                      role="status"
                      data-testid={`extension-result-${entry.id}`}
                      className="flex items-start justify-between gap-2 rounded-md border border-(--color-border) bg-(--color-bg) px-2.5 py-2 text-xs text-(--color-fg)"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={actionResult.outcome === 'succeeded' ? 'success' : 'info'}>
                            {actionResult.outcome === 'succeeded' ? 'Completed' : 'Command confirmed'}
                          </Badge>
                          <span>{actionResult.message}</span>
                        </div>
                        <code className="block break-all font-mono text-2xs text-(--color-fg-muted)">
                          {actionResult.command_preview}
                        </code>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label="Dismiss result"
                        onClick={() => setResults(prev => {
                          const next = { ...prev }
                          delete next[entry.id]
                          return next
                        })}
                      >
                        <Icon name="X" size="sm" />
                      </Button>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

      <Dialog.Root open={pending !== null} onOpenChange={open => { if (!open && !running) setPending(null) }}>
        <Dialog.Content
          data-testid="extension-confirm-dialog"
          aria-describedby={undefined}
          className="max-w-xl border-(--color-border) bg-(--color-bg)"
        >
          {pending && (
            <div className="flex flex-col gap-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-(--color-fg)">
                    {pending.action === 'install' ? `Install ${pending.entry.name}?` : `Remove ${pending.entry.name}?`}
                  </h3>
                  <p className="mt-0.5 text-xs text-(--color-fg-muted)">
                    Review the licence, access scope and exact command before confirming.
                  </p>
                </div>
                <Button variant="ghost" size="xs" aria-label="Close confirmation" disabled={running} onClick={() => setPending(null)}>
                  <Icon name="X" size="sm" />
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-(--color-fg-muted)">
                <Badge variant="default">{ECOSYSTEM_LABELS[pending.entry.ecosystem]}</Badge>
                <span>Licence: {pending.entry.licence}</span>
                <span>Verified: {pending.entry.lastVerified}</span>
              </div>

              {pending.entry.licenceNotice && pending.action === 'install' && (
                <div className="flex flex-col gap-2 rounded-md border border-(--color-border) bg-(--color-warning-subtle) p-3 text-xs text-(--color-warning-fg)">
                  <p className="flex items-start gap-1.5">
                    <Icon name="TriangleAlert" size="sm" className="mt-0.5 shrink-0" />
                    <span>{pending.entry.licenceNotice}</span>
                  </p>
                  <label className="flex cursor-pointer items-center gap-2 text-(--color-fg)">
                    <input
                      type="checkbox"
                      checked={acceptedLicence}
                      onChange={event => setAcceptedLicence(event.target.checked)}
                      className="size-3.5 accent-(--color-accent)"
                    />
                    <span>I confirm this project complies with {pending.entry.licence}.</span>
                  </label>
                </div>
              )}

              <div className="space-y-1">
                <div className="text-xs font-medium text-(--color-fg)">Access scope</div>
                <p className="text-xs text-pretty text-(--color-fg-muted)">{pending.entry.accessScope}</p>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-medium text-(--color-fg)">
                  <Icon name="Terminal" size="sm" className="text-(--color-fg-muted)" />
                  <span>Command preview</span>
                </div>
                <CommandText
                  testId="extension-command-preview"
                  command={pending.action === 'install' ? (pending.entry.installCommand ?? '') : (pending.entry.removeCommand ?? '')}
                />
              </div>

              {isViewOnly && (
                <div
                  role="alert"
                  data-testid="extension-view-only-notice"
                  className="flex items-start gap-1.5 rounded-md border border-(--color-border) bg-(--color-info-subtle) px-3 py-2 text-xs text-(--color-info-fg)"
                >
                  <Icon name="Eye" size="sm" className="mt-0.5 shrink-0" />
                  <span>{VIEW_ONLY_EXPLANATION}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button variant="secondary" size="sm" disabled={running} onClick={() => setPending(null)}>
                  Cancel
                </Button>
                <Button
                  variant={pending.action === 'remove' ? 'danger' : 'primary'}
                  size="sm"
                  loading={running}
                  disabled={
                    isViewOnly
                    || !project
                    || (pending.action === 'install' && Boolean(pending.entry.licenceNotice) && !acceptedLicence)
                  }
                  onClick={() => void runConfirmed()}
                >
                  {pending.action === 'install' ? 'Confirm install' : 'Confirm remove'}
                </Button>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Root>
    </>
  )
}
