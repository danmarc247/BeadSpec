import { create } from 'zustand'
import type { TrackerConnection, TrackerKind } from '../../bindings'
import { variantOf, webAddress, type GuidePlace, type VariantId } from '../../lib/trackers/guide/address'

export interface GuideStart {
  kind: TrackerKind
  variant: VariantId
  /** What is entered so far. A token is never part of it. */
  place: GuidePlace
  showProblems: boolean
}

interface GuideState {
  start: GuideStart | null
  open: (start: GuideStart) => void
  close: () => void
}

/** The guide is opened from the setup, the settings, the help and an error. */
export const useTrackerGuide = create<GuideState>(set => ({
  start: null,
  open: start => set({ start }),
  close: () => set({ start: null }),
}))

/** Opens the guide for a saved connection, or for a tracker that is not set up yet. */
export function openTrackerGuide(connection: TrackerConnection | null, kind: TrackerKind = 'linear', showProblems = false) {
  const { project = '', account = '' } = connection ?? {}
  const shown = connection?.kind ?? kind
  useTrackerGuide.getState().open({
    kind: shown, showProblems, variant: connection ? variantOf(shown, connection) : 'cloud',
    place: { address: connection ? webAddress(shown, connection.address) : '', project, account },
  })
}
