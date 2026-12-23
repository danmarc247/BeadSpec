import { useEffect, useMemo } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { stepOutOfHelp, useHelpStore } from '../../stores/help'
import { finishSetup, goToStep, leaveSetup, offerSetup, useOnboarding } from '../../stores/onboarding'
import { HelpSheet } from '../help/HelpSheet'
import { Button } from '../ui/Button'
import { useReturnFocus } from '../ui/useReturnFocus'
import { cn } from '../../lib/cn'
import { SetupContext, type SetupNavigation } from './setupContext'
import { SETUP_STEPS } from './setupSteps'

/** The first start: a few calm pages over the whole window. Every one can be skipped. */
export function Onboarding() {
  const open = useOnboarding(state => state.open)
  useEffect(() => { void offerSetup() }, [])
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

  const help = useHelpStore(state => state.open)
  // Help that belongs to a setup page ends with it, and help about a view does not cover the setup.
  useEffect(() => {
    const close = () => useHelpStore.setState({ open: false })
    close()
    return close
  }, [])

  const { remember, giveBack } = useReturnFocus()

  const navigation = useMemo<SetupNavigation>(() => ({
    role,
    back: index > 0 ? () => goToStep(steps[index - 1].id) : null,
    next: () => { if (index + 1 < steps.length) goToStep(steps[index + 1].id); else finishSetup() },
    goTo: goToStep,
    finish: finishSetup,
  }), [role, index, steps])

  return (
    <DialogPrimitive.Root open onOpenChange={open => { if (!open) leaveSetup() }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-tour="setup"
          className="@container fixed inset-0 z-50 flex bg-(--color-bg) text-(--color-fg) outline-none"
          // The page puts the focus on its heading.
          onOpenAutoFocus={event => { remember(); event.preventDefault() }}
          onCloseAutoFocus={giveBack}
          // A key pressed by accident should not end the very first setup.
          onEscapeKeyDown={event => {
            if (first || help) event.preventDefault()
            if (help) stepOutOfHelp(event.target)
          }}
          onInteractOutside={event => event.preventDefault()}
        >
          <div className="flex h-full min-w-0 flex-1 flex-col">
            <header className="grid h-16 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-6">
              <span className="text-sm font-semibold">BeadSpec</span>
              <Progress current={index + 1} total={steps.length} />
              <Button variant="ghost" className="-mr-3 justify-self-end" onClick={leaveSetup}>{first ? 'Skip setup' : 'Close'}</Button>
            </header>
            <SetupContext.Provider value={navigation}><Component key={id} /></SetupContext.Provider>
          </div>
          {help && <HelpSheet />}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Progress({ current, total }: { current: number; total: number }) {
  return (
    <div role="img" aria-label={`Step ${current} of ${total}`} className="flex gap-1.5">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn('h-1 w-6 rounded-full transition-colors duration-(--dur-2) motion-reduce:transition-none', i < current ? 'bg-(--color-accent)' : 'bg-(--color-border-strong)')} />
      ))}
    </div>
  )
}
