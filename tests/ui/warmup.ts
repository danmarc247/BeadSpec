import { chromium, type FullConfig } from '@playwright/test'

/**
 * Opens the demo once before the tests. The development server compiles the app on the first
 * visit, which can take longer than a test waits for its first element.
 */
export default async function warmUp({ projects: [{ use }] }: FullConfig) {
  if (process.env.DEMO_FILES) return // A built demo needs no compiling.
  const browser = await chromium.launch(use.launchOptions)
  try {
    const page = await browser.newPage()
    await page.goto(`${use.baseURL}/demo.html`)
    await page.getByRole('navigation', { name: 'Main views' }).waitFor({ timeout: 120_000 })
  } finally {
    await browser.close()
  }
}
