import { Suspense, lazy, useState } from 'react'
import type { WorkflowScope } from '../../lib/workflows/catalogue'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import type { ConfirmedWorkflowSelection } from './WorkflowPicker'

const LazyWorkflowPicker = lazy(() =>
  import('./WorkflowPicker').then(module => ({ default: module.WorkflowPicker })),
)

export interface WorkflowPickerButtonProps {
  project: string
  initialScope?: WorkflowScope
  subjectLabel?: string
  size?: 'xs' | 'sm'
  variant?: 'ghost' | 'secondary' | 'primary'
  onConfirm?: (selection: ConfirmedWorkflowSelection) => void
}

/** Lazy-loaded trigger for the generic "Choose how work is done" workflow picker. */
export function WorkflowPickerButton({
  project,
  initialScope = 'issue',
  subjectLabel,
  size = 'xs',
  variant = 'secondary',
  onConfirm,
}: WorkflowPickerButtonProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant={variant}
        size={size}
        leadingIcon={<Icon name="Workflow" size="sm" />}
        onClick={() => setOpen(true)}
      >
        Choose how work is done
      </Button>
      {open && (
        <Suspense fallback={null}>
          <LazyWorkflowPicker
            project={project}
            initialScope={initialScope}
            subjectLabel={subjectLabel}
            onConfirm={onConfirm}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  )
}
