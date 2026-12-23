import { useTracker } from '../../hooks/useTracker'
import { Button, type ButtonProps } from '../ui/Button'
import { openTrackerGuide } from './guideStore'

/** Opens the guide for the tracker of the open project, or for the first one. */
export function GuideButton(props: Omit<ButtonProps, 'onClick' | 'children'>) {
  const { connection, facts } = useTracker()
  return <Button {...props} onClick={() => openTrackerGuide(connection, facts?.kind)}>Open the guide</Button>
}
