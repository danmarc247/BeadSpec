import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { TrackerBead, TrackerConnection } from '../bindings'
import { useSettings } from '../contexts/SettingsContext'
import { commands, unwrap } from '../ipc'
import { getIntegrationOverride } from '../lib/projectGovernance'
import { buildMapping, differencesOf } from '../lib/trackers/mapping'
import { TRACKERS } from '../lib/trackers/trackers'
import { useReading } from '../stores/trackerReadings'
import { connectionOf, DEFAULT_TRACKER_SETTINGS, useTrackerSettingsStore } from '../stores/trackerSettings'
import { useActiveProject } from './useProject'

const NO_BEADS: TrackerBead[] = []

/** The tracker of the active project. Never contacts it. */
export function useTracker() {
  const project = useActiveProject()
  const { settings: appSettings } = useSettings()
  const settings = useTrackerSettingsStore(({ projects }) => (project ? projects[project] : undefined)) ?? DEFAULT_TRACKER_SETTINGS
  const override = getIntegrationOverride(appSettings, project, 'trackers')
  const effectiveEnabled = override === 'off' ? false : override === 'on' ? true : settings.enabled
  const effectiveSettings = useMemo(
    () => (effectiveEnabled === settings.enabled ? settings : { ...settings, enabled: effectiveEnabled }),
    [effectiveEnabled, settings],
  )
  const connection = useMemo(() => connectionOf(effectiveSettings), [effectiveSettings])
  const { tracker } = settings
  return {
    project,
    settings,
    enabled: effectiveEnabled,
    /** Null for "None", and while the module is off. */
    facts: effectiveEnabled && tracker !== 'none' ? TRACKERS[tracker] : null,
    /** Null until it is set up. */
    connection,
  }
}

export const trackerInfoKey = (connection: TrackerConnection | null) => ['tracker-info', connection] as const

/** Which host gets the token, and whether there is one. */
export function useTrackerInfo(connection: TrackerConnection | null) {
  return useQuery({
    queryKey: trackerInfoKey(connection),
    queryFn: () => unwrap(commands.inspectTrackerConnection(connection!)),
    enabled: connection !== null,
    retry: false,
  })
}

/** What the beads say about their outside issues, from Beads alone. */
function useTrackerBeads(project: string | null, connection: TrackerConnection | null) {
  return useQuery({
    queryKey: ['tracker-beads', project, connection],
    queryFn: () => unwrap(commands.listTrackerBeads(project!, connection!)),
    enabled: project !== null && connection !== null,
    staleTime: 10_000,
    retry: false,
  })
}

export function useMapping() {
  const { project, connection } = useTracker()
  const beads = useTrackerBeads(project, connection)
  const { reading } = useReading(connection)
  const rows = useMemo(() => buildMapping(beads.data ?? NO_BEADS, reading), [beads.data, reading])
  return { beads, rows }
}

/** The outside issue of one bead. Null if it names none. */
export function useOutsideIssue(id: string) {
  const { project, facts, connection } = useTracker()
  const beads = useTrackerBeads(project, connection)
  const { reading } = useReading(connection)
  return useMemo(() => {
    const bead = beads.data?.find(entry => entry.id === id)
    if (!facts || !connection || !bead || bead.link.kind === 'none') return null
    const { link } = bead
    const issue = link.kind === 'issue' ? reading?.issues.find(entry => entry.key === link.key) ?? null : null
    const isPullRequest = link.kind === 'issue' && !issue && (reading?.pull_requests.includes(link.key) ?? false)
    return { facts, connection, bead, reading, issue, isPullRequest, differences: issue ? differencesOf(issue, bead) : [] }
  }, [beads.data, connection, facts, id, reading])
}
