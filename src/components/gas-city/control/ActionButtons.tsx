import { useState, type ReactNode } from 'react'
import { useViewOnlyProps } from '../../../hooks/useProjectPermission'
import { Button, type ButtonProps } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { IconButton } from '../../ui/IconButton'
import { Menu, MenuItem } from '../../ui/Menu'
import { useCity } from '../shared/cityContext'
import type { CityAction } from './cityActions'
import { useCityControls } from './controls'

/** One action as a button. Shows that it is under way until it is done. */
export function ActionButton({ action, about, ...props }: { action: CityAction; about?: string } & Pick<ButtonProps, 'variant' | 'size' | 'className'>) {
  const { act } = useCityControls()
  const viewOnly = useViewOnlyProps(useCity().city.path)
  const [isRunning, setRunning] = useState(false)
  const run = async () => {
    setRunning(true)
    await act(action)
    setRunning(false)
  }
  return (
    <Button {...props} aria-label={about && `${action.label} (${about})`} leadingIcon={<Icon name={action.icon} size="sm" />} loading={isRunning} onClick={() => void run()} {...viewOnly}>
      {action.label}
    </Button>
  )
}

/** The rest of the actions, behind three dots. */
export function ActionMenu({ actions, label, children }: { actions: CityAction[]; label: string; children?: ReactNode }) {
  const { act } = useCityControls()
  const reason = useViewOnlyProps(useCity().city.path).title
  const [isOpen, setOpen] = useState(false)
  if (actions.length === 0 && !children) return null
  return (
    <Menu
      open={isOpen} onOpenChange={setOpen} label={label} align="end"
      trigger={<IconButton label={label} size="sm"><Icon name="Ellipsis" size="sm" /></IconButton>}
    >
      {actions.map(action => <MenuItem key={action.label} icon={action.icon} reason={reason} onSelect={() => void act(action)}>{action.label}</MenuItem>)}
      {children}
    </Menu>
  )
}
