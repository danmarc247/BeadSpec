import { useActiveProject } from '../../hooks/useProject'
import type { TrackerFacts } from '../../lib/trackers/trackers'
import { useTrackerSetup } from '../trackers/setupStore'
import { Button } from '../ui/Button'
import { SetupPage, SetupStep } from './SetupPage'

/** For a tracker that was chosen in Settings, but has no address yet. */
export function TrackerSetup({ facts }: { facts: TrackerFacts }) {
  const project = useActiveProject()
  const setOpen = useTrackerSetup(state => state.setOpen)
  return (
    <SetupPage tool="trackers" title={`${facts.name} is not set up yet`} topic="beadspec.tracker" project={project} tab="view.tracker" data-tour="tracker-setup">
      <SetupStep number={1} done title={`${facts.name} is chosen for this project`} />
      <SetupStep number={2} title="Say where the issues are, and add a token">
        <p>A guide shows where to find the address and which rights the token needs. BeadSpec+ only reads.</p>
        <Button variant="primary" size="lg" onClick={() => setOpen(true)}>Set up {facts.name}</Button>
      </SetupStep>
      <SetupStep number={3} title="Read the issues">
        <p>BeadSpec+ asks {facts.name} only when you press “Read from {facts.name}”. The list then shows which issues belong together and where they differ.</p>
      </SetupStep>
    </SetupPage>
  )
}
