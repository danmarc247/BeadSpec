import { useState } from 'react'
import { useSetAppState } from '../../contexts/HashStateContext'
import { useTracker, useTrackerInfo } from '../../hooks/useTracker'
import { TRACKERS } from '../../lib/trackers/trackers'
import { useOnboarding } from '../../stores/onboarding'
import { useReading } from '../../stores/trackerReadings'
import { useTrackerSettingsStore, type TrackerChoice } from '../../stores/trackerSettings'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ConnectionForm } from './ConnectionForm'
import { ReadButton, ReadingProblem, ReadingSummary } from './ReadingStatus'
import { useTrackerSetup } from './setupStore'
import { TrackerPicker } from './TrackerPicker'

type Step = 'tracker' | 'place' | 'read'
const STEPS: Step[] = ['tracker', 'place', 'read']
const TITLES: Record<Step, string> = { tracker: 'Choose a tracker', place: 'Where the issues are', read: 'Read the issues' }

/** The optional setup, step by step. The settings offer the same on one page. */
export function TrackerSetup() {
  const { open, setOpen } = useTrackerSetup()
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {open && <Steps close={() => setOpen(false)} />}
    </Dialog.Root>
  )
}

function Steps({ close }: { close: () => void }) {
  const { project, settings, connection } = useTracker()
  const update = useTrackerSettingsStore(state => state.update)
  const setState = useSetAppState()
  // Opened from the first setup, it leads back there.
  const inSetup = useOnboarding(state => state.open)
  const [choice, setChoice] = useState<TrackerChoice>(settings.tracker)
  // Whoever chose a tracker already came here to finish or correct the rest.
  const [step, setStep] = useState<Step>(settings.enabled && settings.tracker !== 'none' ? 'place' : 'tracker')
  const { reading } = useReading(connection)
  const host = useTrackerInfo(connection).data?.host
  const facts = choice === 'none' ? null : TRACKERS[choice]
  const number = STEPS.indexOf(step) + 1

  function chooseTracker() {
    if (!project) return
    update(project, { enabled: true, tracker: choice })
    if (choice === 'none') close()
    else setStep('place')
  }

  return (
    <Dialog.Content data-tour="tracker-setup">
      <Dialog.Header>{TITLES[step]}</Dialog.Header>
      <Dialog.Body className="space-y-4">
        <p className="text-xs">Step {number} of {STEPS.length}</p>
        {step === 'tracker' && (
          <>
            <p>Where does your team keep its issues? BeadSpec+ shows them next to your beads. It only reads and never changes them.</p>
            <TrackerPicker value={choice} onChange={setChoice} />
            {choice === 'none' && <p>With None, this project tracks its work in Beads alone. Everything in BeadSpec+ works that way.</p>}
          </>
        )}
        {step === 'place' && facts && (
          <ConnectionForm key={facts.kind} facts={facts} submitLabel="Continue" onSaved={() => setStep('read')} />
        )}
        {step === 'read' && facts && connection && (
          <>
            <p>
              BeadSpec+ asks {facts.name} for the titles, states, priorities, labels and assignees of {connection.project}.
              It sends nothing about your beads. It asks only when you press this button, never by itself.
              {host && ` The token is sent only to ${host}.`}
            </p>
            <p role="status">{reading && <ReadingSummary facts={facts} connection={connection} />}</p>
            <ReadingProblem connection={connection} />
            <ReadButton facts={facts} connection={connection} />
          </>
        )}
      </Dialog.Body>
      <Dialog.Footer>
        {step !== 'tracker' && <Button variant="ghost" className="mr-auto" onClick={() => setStep(step === 'read' ? 'place' : 'tracker')}>Back</Button>}
        {step === 'read' && reading
          ? <Button variant="primary" onClick={() => { close(); if (!inSetup) setState({ view: 'tracker' }) }}>{inSetup ? 'Back to the setup' : 'Show the mapping'}</Button>
          : <Button onClick={close}>{step === 'read' ? 'Do this later' : 'Cancel'}</Button>}
        {step === 'tracker' && <Button variant="primary" onClick={chooseTracker}>{choice === 'none' ? 'Use no tracker' : 'Continue'}</Button>}
      </Dialog.Footer>
    </Dialog.Content>
  )
}
