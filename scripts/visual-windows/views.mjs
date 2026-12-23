// What the visual test photographs. A new view is one entry here.

const mainNav = page => page.getByRole('navigation', { name: 'Main views' })
const fromNav = name => async page => {
  // An open dialog hides the page behind it, which would look like a missing view.
  await mainNav(page).waitFor()
  const button = mainNav(page).getByRole('button', { name, exact: true })
  // The app offers some views only with a project or a tool.
  if (!(await button.count())) return false
  await button.click()
}
const closeDialog = async page => {
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
}

/**
 * open: brings the view up. Returns false when the app does not offer it right now.
 * close: undoes what would cover the next view.
 * nav: its name in the main navigation, used to find views that are missing here.
 * window: 'quick-capture' for the separate window; the main window otherwise.
 */
export const VIEWS = [
  ...[
    ['all', 'All'],
    ['focus', 'Focus'],
    ['ready', 'Ready'],
    ['health', 'Health'],
    ['activity', 'Activity'],
    ['processes', 'Code flows'],
    ['memory', 'Memory'],
    ['openspec', 'OpenSpec'],
  ].map(([id, nav]) => ({ id, nav, open: fromNav(nav) })),
  {
    id: 'project-menu',
    open: page => page.getByRole('button', { name: /project/i }).first().click(),
    close: closeDialog,
  },
  {
    id: 'command-palette',
    open: page => page.keyboard.press('Control+k'),
    close: closeDialog,
  },
  {
    id: 'settings',
    open: page => page.getByRole('button', { name: 'Settings' }).click(),
    close: closeDialog,
  },
  { id: 'quick-capture', window: 'quick-capture', size: { width: 540, height: 220 }, open: async () => {} },
]

export const THEMES = ['dark', 'light']

/** 800x600 is the size of the app's first start. */
export const SIZES = [
  { width: 800, height: 600 },
  { width: 1440, height: 900 },
]

/** Names in the main navigation that no entry above covers. */
export function unlistedViews(navNames, views = VIEWS) {
  const known = new Set(views.map(view => view.nav))
  return navNames.filter(name => !known.has(name))
}
