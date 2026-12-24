import { useRef, useState } from 'react'
import { errorMessage } from '../../../lib/errorMessage'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { CopyCommand } from '../shared/CopyCommand'
import type { Question } from './cityActions'

interface Props {
  question: Question
  command: string | null
  /** Fails when nothing was done. The question stays then. */
  onConfirm: () => Promise<void>
  onClose: () => void
}

export function QuestionDialog({ question: { title, text, button, isFinal }, command, onConfirm, onClose }: Props) {
  const cancel = useRef<HTMLButtonElement>(null)
  const [isRunning, setRunning] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const confirm = async () => {
    setRunning(true)
    setProblem(null)
    try {
      await onConfirm()
    } catch (error) {
      setProblem(errorMessage(error))
      setRunning(false)
    }
  }
  return (
    <Dialog.Root open onOpenChange={open => { if (!open && !isRunning) onClose() }}>
      <Dialog.Content
        size="form"
        data-tour="gas-city-question"
        onOpenAutoFocus={event => {
          event.preventDefault()
          cancel.current?.focus()
        }}
      >
        <Dialog.Header>{title}</Dialog.Header>
        <Dialog.Body className="space-y-4">
          <p className="text-(--color-fg)">{text}</p>
          {command && <CopyCommand label="In a terminal" command={command} />}
          {problem && <p role="alert" className="break-words text-(--color-danger-fg)">{problem}</p>}
        </Dialog.Body>
        <Dialog.Footer>
          <Button ref={cancel} disabled={isRunning} onClick={onClose}>Cancel</Button>
          <Button variant={isFinal ? 'danger' : 'primary'} loading={isRunning} onClick={() => void confirm()}>{button}</Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  )
}
