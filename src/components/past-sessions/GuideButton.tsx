import { useSessionSearchStore } from '../../stores/sessionSearch'
import { Button } from '../ui/Button'

/** Opens the guide. */
export function GuideButton({ children = 'Open the guide', ...props }: Omit<React.ComponentProps<typeof Button>, 'onClick'>) {
  const setWizard = useSessionSearchStore(state => state.setWizard)
  return <Button {...props} onClick={() => setWizard(true)}>{children}</Button>
}
