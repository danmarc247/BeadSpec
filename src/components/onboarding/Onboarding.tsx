import { useEffect, useMemo } from 'react'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useHelpStore } from '../../stores/help'
import { finishSetup, goToStep, leaveSetup, useOnboarding } from '../../stores/onboarding'
import { SetupContext, type SetupNavigation } from './setupContext'
import { SETUP_STEPS } from './setupSteps'
import { WizardFrame } from './WizardFrame'

const STEP_LABELS: Record<string, string> = {
  role: 'Role',
  together: 'How it fits',
  project: 'Project',
  tools: 'Tools',
  parts: 'Modules',
  finish: 'Ready',
}

/** The first start: a few calm pages over the whole window. Every one can be skipped. */
export function Onboarding() {
  const open = useOnboarding(state => state.open)
  return open ? <Setup /> : null
}

function Setup() {
  const role = useModuleSettingsStore(state => state.role)
  const saved = useOnboarding(state => state.step)
  const first = useOnboarding(state => state.unasked)
  const steps = useMemo(() => SETUP_STEPS.filter(step => step.roles.includes(role)), [role])
  // A page that this role does not have, or that a newer version removed, starts over.
  const index = Math.max(0, steps.findIndex(step => step.id === saved))
  const { id, Component } = steps[index]

  // Help that belongs to a setup page ends with it.
  useEffect(() => () => useHelpStore.setState({ open: false }), [])

  const navigation = useMemo<SetupNavigation>(() => ({
    role,
    back: index > 0 ? () => goToStep(steps[index - 1].id) : null,
    next: () => { if (index + 1 < steps.length) goToStep(steps[index + 1].id); else finishSetup() },
    goTo: goToStep,
    finish: finishSetup,
  }), [role, index, steps])

  const stepLabels = useMemo(() => steps.map(s => STEP_LABELS[s.id] ?? s.id), [steps])

  return (
    <WizardFrame
      name="BeadSpec+"
      data-tour="setup"
      current={index + 1}
      total={steps.length}
      stepLabels={stepLabels}
      onSelectStep={idx => { if (steps[idx]) goToStep(steps[idx].id) }}
      closeLabel={first ? 'Skip setup' : 'Close'}
      onClose={leaveSetup}
      keepOnEscape={first}
    >
      <SetupContext.Provider value={navigation}><Component key={id} /></SetupContext.Provider>
    </WizardFrame>
  )
}
