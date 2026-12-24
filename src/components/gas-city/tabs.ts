import type { ComponentType } from 'react'
import type { IconName } from '../ui/Icon'
import { AboutTab } from './about/AboutTab'
import { ActivityTab } from './activity/ActivityTab'
import { AgentsTab } from './agents/AgentsTab'
import { ChatTab } from './chat/ChatTab'
import { ConvoysTab } from './convoys/ConvoysTab'
import { MailTab } from './mail/MailTab'
import { OrdersTab } from './orders/OrdersTab'
import { OverviewTab } from './overview/OverviewTab'
import { PacksTab } from './packs/PacksTab'
import { RigsTab } from './rigs/RigsTab'

export interface CityTab {
  /** Kept in the URL hash as `gasCityTab`. */
  id: string
  label: string
  icon: IconName
  /** Rendered inside a CityContext. Use a hook from useGasCity and a CitySection. */
  Component: ComponentType
  /** Shown only while chat is switched on in Settings. */
  chat?: true
}

/** The tabs of a city, in order. A new tab is one folder and one line here. */
export const CITY_TABS: readonly CityTab[] = [
  { id: 'overview', label: 'Overview', icon: 'LayoutDashboard', Component: OverviewTab },
  { id: 'agents', label: 'Agents', icon: 'Bot', Component: AgentsTab },
  { id: 'rigs', label: 'Rigs', icon: 'Building', Component: RigsTab },
  { id: 'convoys', label: 'Convoys', icon: 'Truck', Component: ConvoysTab },
  { id: 'orders', label: 'Orders', icon: 'CalendarClock', Component: OrdersTab },
  { id: 'mail', label: 'Mail', icon: 'Mail', Component: MailTab },
  { id: 'packs', label: 'Packs', icon: 'Package', Component: PacksTab },
  { id: 'chat', label: 'Chat', icon: 'MessageSquare', Component: ChatTab, chat: true },
  { id: 'activity', label: 'Activity', icon: 'Activity', Component: ActivityTab },
  { id: 'about', label: 'What is Gas City?', icon: 'CircleHelp', Component: AboutTab },
]
