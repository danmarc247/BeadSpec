import { useEffect, useMemo } from 'react'
import type { CityChat } from '../../../bindings'
import { changeProgress, finishChatSetup, leaveChatSetup, NEW_PROGRESS, useChatSettings } from '../../../stores/chatSettings'
import { useHelpStore } from '../../../stores/help'
import { useModuleSettingsStore } from '../../../stores/moduleSettings'
import { SetupContext, type SetupNavigation } from '../../onboarding/setupContext'
import { WizardFrame } from '../../onboarding/WizardFrame'
import { useCity } from '../shared/cityContext'
import { takenBy } from './setupPages'
import { stepsFor } from './setupSteps'

/** The setup of chat for one city. It goes on where it was closed; tokens are not kept for that. */
export function ChatSetup({ chat }: { chat: CityChat }) {
  const { city } = useCity()
  const open = useChatSettings(state => state.open === city.path)
  return open ? <Setup chat={chat} city={city.path} /> : null
}

function Setup({ chat, city }: { chat: CityChat; city: string }) {
  const role = useModuleSettingsStore(state => state.role)
  const progress = useChatSettings(state => state.cities[city]) ?? NEW_PROGRESS
  // When Slack is taken, its setup ends with the choice of the app, which says so.
  const taken = progress.app === 'slack' && takenBy(chat) !== null
  const steps = useMemo(() => stepsFor(progress.app).filter(step => !taken || step.id === 'use' || step.id === 'app'), [progress.app, taken])
  const index = Math.max(0, steps.findIndex(step => step.id === progress.step))
  const { id, Component } = steps[index]

  useEffect(() => {
    useChatSettings.setState({ shown: true })
    return () => {
      useChatSettings.setState({ shown: false })
      // Help that belongs to the setup ends with it.
      useHelpStore.setState({ open: false })
    }
  }, [])

  const navigation = useMemo<SetupNavigation>(() => {
    const goTo = (step: string) => changeProgress(city, { step })
    const finish = () => finishChatSetup(city)
    return {
      role,
      back: index > 0 ? () => goTo(steps[index - 1].id) : null,
      next: () => { if (index + 1 < steps.length) goTo(steps[index + 1].id); else finish() },
      goTo,
      finish,
    }
  }, [role, index, steps, city])

  return (
    <WizardFrame name={`Chat for ${chat.city_name}`} data-tour="chat-setup" current={index + 1} total={steps.length} onClose={leaveChatSetup}>
      <SetupContext.Provider value={navigation}><Component key={id} chat={chat} progress={progress} /></SetupContext.Provider>
    </WizardFrame>
  )
}
