import { useCallback, useEffect, useRef, useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useSettings } from '../../contexts/SettingsContext'
import { useActiveProject } from '../../hooks/useProject'
import { isSample } from '../../lib/learn/sample'
import { sampleAddress } from '../../sample/options'
import { useModuleSettingsStore } from '../../stores/moduleSettings'
import { useOnboarding } from '../../stores/onboarding'
import { closeSampleProject, useSampleProject } from '../../stores/sampleProject'
import { Dialog } from '../ui/Dialog'
import { SampleFrame } from './SampleFrame'
import { started, useFrameKey, type SampleStatus } from './sampleStart'

/** The whole app with the sample project, over the window. Every opening starts it anew. */
export function SampleProject() {
  const open = useSampleProject(state => state.open)
  if (!open || isSample()) return null
  return (
    <Dialog.Root open onOpenChange={next => { if (!next) closeSampleProject() }}>
      <DialogPrimitive.Portal><SampleWindow /></DialogPrimitive.Portal>
    </Dialog.Root>
  )
}

function SampleWindow() {
  const { settings: { theme, density } } = useSettings()
  const role = useModuleSettingsStore(state => state.role)
  const inSetup = useOnboarding(state => state.open)
  const project = useActiveProject()
  // Later changes of a setting would load the sample again and lose what was done in it.
  const [address] = useState(() => sampleAddress({ role, theme, density, changes: [] }))
  const [starts, setStarts] = useState(0)
  const [status, setStatus] = useState<SampleStatus>('starting')
  const frame = useRef<HTMLIFrameElement>(null)
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const abort = new AbortController()
    started(frame.current!, abort.signal).then(
      () => {
        if (abort.signal.aborted) return
        setStatus('ready')
        frame.current?.contentWindow?.focus()
      },
      error => {
        if (abort.signal.aborted) return
        console.error(error)
        setStatus('failed')
      },
    )
    return () => abort.abort()
  }, [starts])

  useFrameKey(frame, status, useCallback(() => content.current?.querySelector<HTMLElement>('[data-sample-back]')?.focus(), []))

  const restart = () => {
    setStatus('starting')
    setStarts(count => count + 1)
  }

  return (
    <Dialog.BareContent
      ref={content}
      tabIndex={-1}
      aria-describedby={undefined}
      data-tour="sample-project"
      className="fixed inset-0 z-50 flex flex-col bg-(--color-bg) text-(--color-fg) outline-none"
      onOpenAutoFocus={event => { event.preventDefault(); content.current?.focus() }}
    >
      <DialogPrimitive.Title className="sr-only">Sample project</DialogPrimitive.Title>
      <SampleFrame
        frame={frame} frameKey={String(starts)} address={address} status={status}
        note="Nothing is saved, and your own projects are not affected."
        restart={{ label: 'Start again', onClick: restart }}
        back={{ label: inSetup ? 'Back to the setup' : project ? 'Back to my project' : 'Back to BeadSpec+', onClick: closeSampleProject }}
        failure="Your own projects are not affected."
      />
    </Dialog.BareContent>
  )
}
