import { execFileSync } from 'node:child_process'
import { mkdirSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Locator, Page } from '@playwright/test'

export const RECORDING = process.env.RECORD_VIDEOS === '1'
export const VIDEO_OUTPUT_DIR = resolve(process.cwd(), 'assets/promo-videos')

/** Calm pacing pause when recording; zero delay during normal fast E2E runs. */
export async function pause(page: Page, ms: number) {
  if (!RECORDING) return
  await page.waitForTimeout(ms)
}

/** Smoothly zooms the viewport onto the center of `target` so viewers can read details calmly. */
export async function zoomTo(page: Page, target: Locator, scale = 1.24, holdMs = 1800) {
  if (!RECORDING) return
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) {
    await pause(page, holdMs)
    return
  }
  const vp = page.viewportSize() ?? { width: 1440, height: 900 }
  const ox = Math.max(8, Math.min(92, ((box.x + box.width / 2) / vp.width) * 100))
  const oy = Math.max(8, Math.min(92, ((box.y + box.height / 2) / vp.height) * 100))

  await page.evaluate(
    ({ x, y, s }) => {
      const root = document.documentElement
      root.style.transition = 'transform 850ms cubic-bezier(0.22, 1, 0.36, 1)'
      root.style.transformOrigin = `${x}% ${y}%`
      root.style.transform = `scale(${s})`
    },
    { x: ox, y: oy, s: scale },
  )
  await page.waitForTimeout(900 + holdMs)
}

/** Smoothly zooms back out to the full 100% app frame. */
export async function zoomOut(page: Page, holdMs = 950) {
  if (!RECORDING) return
  await page.evaluate(() => {
    const root = document.documentElement
    root.style.transition = 'transform 850ms cubic-bezier(0.22, 1, 0.36, 1)'
    root.style.transform = 'scale(1)'
  })
  await page.waitForTimeout(900 + holdMs)
}

/** Glides the cursor smoothly over an element before clicking when recording. */
export async function calmClick(page: Page, target: Locator, afterMs = 900) {
  if (RECORDING) {
    await target.scrollIntoViewIfNeeded()
    const box = await target.boundingBox()
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 })
      await page.waitForTimeout(260)
    }
  }
  await target.click()
  await pause(page, afterMs)
}

/**
 * Finalizes the Playwright WebM recording for `page` and transcodes it to a crisp,
 * broadly playable H.264 MP4 in `assets/promo-videos/<slug>.mp4`.
 */
export async function savePromoVideo(page: Page, slug: string) {
  if (!RECORDING) return
  const video = page.video()
  if (!video) return
  // Close page so Playwright flushes the WebM file completely.
  await page.close()
  const webmPath = await video.path()
  mkdirSync(VIDEO_OUTPUT_DIR, { recursive: true })
  const mp4Path = join(VIDEO_OUTPUT_DIR, `${slug}.mp4`)

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      webmPath,
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      mp4Path,
    ],
    { stdio: 'ignore' },
  )
  try {
    unlinkSync(webmPath)
  } catch {
    // Ignore cleanup race if Playwright already moved the file.
  }
}
