import { RemoteCities } from './contexts/RemoteCities'
import type { ComponentType } from 'react'
import type { IconName } from '../ui/Icon'
import { AboutTab } from './about/AboutTab'
import { ActivityTab } from './activity/ActivityTab'
import { AgentsTab } from './agents/AgentsTab'
import { CommandsTab } from './commands/CommandsTab'
import { ChatTab } from './chat/ChatTab'
import { ComputerTab } from './computer/ComputerTab'
import { ConvoysTab } from './convoys/ConvoysTab'
import { MailTab } from './mail/MailTab'
import { FormulasTab } from './formulas/FormulasTab'
import { HealthTab } from './operations/Operations'
import { WaitsTab } from './waits/WaitsTab'
import { OrdersTab } from './orders/OrdersTab'
import { OverviewTab } from './overview/OverviewTab'
import { PacksTab } from './packs/PacksTab'
import { RigsTab } from './rigs/RigsTab'
import { SettingsTab } from './settings/SettingsTab'

export interface CityTab {
  /** Kept in the URL hash as `gasCityTab`. */
  id: string
  label: string
  icon: IconName
  /** Rendered inside a CityContext. Use a hook from useGasCity and a CitySection. */
  Component: ComponentType
  /** Shown only while chat is switched on in Settings. */
  chat?: true
  /** Always in view, also when the others do not fit. */
  pinned?: true
}

/** The tabs of a city, in order. A new tab is one folder and one line here. */
export const CITY_TABS: readonly CityTab[] = [
  { id: 'overview', label: 'Overview', icon: 'LayoutDashboard', Component: OverviewTab },
  { id: 'agents', label: 'Agents', icon: 'Bot', Component: AgentsTab },
  { id: 'rigs', label: 'Rigs', icon: 'Building', Component: RigsTab },
  { id: 'convoys', label: 'Convoys', icon: 'Truck', Component: ConvoysTab },
  { id: 'orders', label: 'Orders', icon: 'CalendarClock', Component: OrdersTab },
  { id: 'formulas', label: 'Formulas', icon: 'Workflow', Component: FormulasTab },
  { id: 'waits', label: 'Waits & loops', icon: 'Clock', Component: WaitsTab },
  { id: 'health', label: 'Health', icon: 'HeartPulse', Component: HealthTab },
  { id: 'mail', label: 'Mail', icon: 'Mail', Component: MailTab },
  { id: 'packs', label: 'Packs', icon: 'Package', Component: PacksTab },
  { id: 'settings', label: 'Settings', icon: 'Settings', Component: SettingsTab },
  { id: 'chat', label: 'Chat', icon: 'MessageSquare', Component: ChatTab, chat: true },
  { id: 'activity', label: 'Activity', icon: 'Activity', Component: ActivityTab },
  { id: 'contexts', label: 'Remote cities', icon: 'Globe', Component: RemoteCities },
  { id: 'computer', label: 'Computer', icon: 'Server', Component: ComputerTab },
  { id: 'commands', label: 'All commands', icon: 'SquareTerminal', Component: CommandsTab },
  { id: 'about', label: 'What is Gas City?', icon: 'CircleHelp', Component: AboutTab, pinned: true },
]
