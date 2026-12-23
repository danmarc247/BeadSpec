import { useContext } from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { useSettings } from '../../contexts/SettingsContext'
import { TooltipConfigContext } from './tooltipConfig'

export function AppTooltipProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings()
  const { enabled, delayMs } = settings.tooltips
  return (
    <TooltipConfigContext.Provider value={{ enabled, delayMs }}>
      <TooltipPrimitive.Provider delayDuration={delayMs}>
        {children}
      </TooltipPrimitive.Provider>
    </TooltipConfigContext.Provider>
  )
}

interface TooltipProps {
  label: string
  shortcut?: string
  description?: string
  children: React.ReactNode
}

export function Tooltip({ label, shortcut, description, children }: TooltipProps) {
  const { enabled } = useContext(TooltipConfigContext)
  if (!enabled) return <>{children}</>
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>
        {children}
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          forceMount
          side="bottom"
          sideOffset={6}
          className="z-[9999] max-w-xs rounded-sm bg-(--color-fg) px-2 py-1 text-(--color-bg) shadow-(--shadow-popover) data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 duration-(--dur-1) motion-reduce:animate-none motion-reduce:transition-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium">{label}</span>
            {shortcut && (
              <kbd className="ml-auto rounded-sm border border-current/35 px-1 font-mono text-2xs leading-4">
                {shortcut}
              </kbd>
            )}
          </div>
          {description && (
            <div className="mt-0.5 text-2xs opacity-85">{description}</div>
          )}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
