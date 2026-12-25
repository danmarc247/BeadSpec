/** Every tab that can be switched off, and the rules for doing so. The views are in the order of the navigation. */
export const VIEW_IDS = [
  'needs-you', 'all', 'focus', 'ready', 'board', 'progress', 'costs', 'health', 'activity', 'processes', 'memory', 'changes', 'gascity', 'tracker', 'past-sessions',
] as const
export type TopLevelView = (typeof VIEW_IDS)[number]

export const ISSUE_TABS = [
  { id: 'details', label: 'Details' },
  { id: 'dependencies', label: 'Dependencies' },
  { id: 'activity', label: 'Activity' },
  { id: 'code', label: 'Code changes' },
  { id: 'impact', label: 'Impact' },
] as const
export type IssueTab = (typeof ISSUE_TABS)[number]['id']

export const HEALTH_TABS = [
  { id: 'checks', label: 'Checks' },
  { id: 'findings', label: 'Worker findings' },
  { id: 'formulas', label: 'Formulas' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'reviews', label: 'Reviews' },
] as const
export type HealthTab = (typeof HEALTH_TABS)[number]['id']
/** What agents saved with Ruflo. These tabs go away together with that part. */
export const RUFLO_HEALTH_TABS: readonly HealthTab[] = ['sessions', 'reviews']
export const healthTabs = (ruflo: boolean) => HEALTH_TABS.filter(({ id }) => ruflo || !RUFLO_HEALTH_TABS.includes(id))

interface TabIds { view: TopLevelView; issue: IssueTab; health: HealthTab }
export type TabPlace = keyof TabIds
/** How the settings, their search and screen readers call a tab: "Activity" alone would be two tabs. */
export const tabName = (place: TabPlace, label: string) => ({ view: `${label} tab`, issue: `${label} in issues`, health: `${label} in Health` })[place]

/** As it is saved in the settings. */
export type TabKey = { [Place in TabPlace]: `${Place}.${TabIds[Place]}` }[TabPlace]

export const tabKey = <Place extends TabPlace>(place: Place, id: TabIds[Place]) => `${place}.${id}` as TabKey

/** The details are the issue itself, so they have no switch. */
const KEYS: ReadonlySet<string> = new Set([
  ...VIEW_IDS.map(id => tabKey('view', id)),
  ...ISSUE_TABS.filter(({ id }) => id !== 'details').map(({ id }) => tabKey('issue', id)),
  ...HEALTH_TABS.map(({ id }) => tabKey('health', id)),
])

export const isTabKey = (value: unknown): value is TabKey => typeof value === 'string' && KEYS.has(value)

/** The hidden tabs from saved settings. Older versions saved none. */
export function readHidden(stored: unknown): TabKey[] {
  if (!Array.isArray(stored)) return []
  const hidden = [...new Set(stored.filter(isTabKey))]
  const health = HEALTH_TABS.map(({ id }) => tabKey('health', id))
  return health.every(key => hidden.includes(key)) ? hidden.filter(key => key !== health[0]) : hidden
}

interface WithId<Id extends string> { id: Id }

/** The tabs to list: the ones that are on, and a hidden one while it is open. */
export function shownTabs<Place extends TabPlace, Tab extends WithId<TabIds[Place]>>(
  place: Place, tabs: readonly Tab[], hidden: readonly TabKey[], open: TabIds[Place],
): Tab[] {
  return tabs.filter(({ id }) => id === open || !hidden.includes(tabKey(place, id)))
}

/** Whether nothing would be left without these. */
export const isLastOf = (tabs: ReadonlyArray<WithId<string>>, ids: readonly string[]) => tabs.every(({ id }) => ids.includes(id))

/** The tab that opens when this one is hidden while it is open. */
export function afterHiding<Id extends string>(tabs: ReadonlyArray<WithId<Id>>, id: Id): Id | null {
  const at = tabs.findIndex(tab => tab.id === id)
  return (tabs[at + 1] ?? tabs[at - 1])?.id ?? null
}
