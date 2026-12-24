import { join } from 'node:path'
import { test } from './demo'
import { STOPS, visit } from './tour.screenshots'

// Pictures of every stop of the tour. They are for looking at the app as a whole, not for the
// docs (see docs.screenshots.ts for those). The number in a file name is the position in the list.
const OUTPUT_DIR = process.env.SCREENSHOT_DIR ?? 'build/tour'
const THEME = process.env.SCREENSHOT_THEME ?? 'oled'

STOPS.forEach((stop, index) => {
  const file = `${String(index + 1).padStart(2, '0')}-${stop.name}`
  test(file, async ({ page, openDemo }) => {
    await visit(stop, page, openDemo, THEME)
    if (!stop.keepPointer) await page.mouse.move(0, 0)
    // Popovers and the panels below them move into place for a moment.
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(OUTPUT_DIR, `${file}.png`), animations: 'disabled', caret: 'hide' })
  })
})
