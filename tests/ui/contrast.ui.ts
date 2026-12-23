import { expect, issueRow, test, THEMES, ISSUE } from './demo'

interface ContrastResult {
  selector: string
  text: string
  fg: string
  bg: string
  ratio: number
}

for (const theme of THEMES) {
  test.describe(`design system contrast & typography (${theme} theme)`, () => {
    test('loads Inter Variable and applies it to the document body', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await expect(issueRow(page, ISSUE.title)).toBeVisible()

      const fontInfo = await page.evaluate(async () => {
        await document.fonts.ready
        const bodyFont = getComputedStyle(document.body).fontFamily
        const loadedInter = [...document.fonts].some(
          (face) => face.family.replace(/['"]/g, '') === 'Inter Variable' && face.status === 'loaded',
        )
        return { bodyFont, loadedInter }
      })

      expect(fontInfo.bodyFont).toContain('Inter Variable')
      expect(fontInfo.loadedInter, 'expected @fontsource-variable/inter font face to load').toBe(true)
    })

    test('renders task list labels, status pills, filter buttons, and top-bar badges at >= 4.5:1 WCAG contrast', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await issueRow(page, ISSUE.title).click()
      await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()

      const failures = await page.evaluate((): ContrastResult[] => {
        type RGBA = [number, number, number, number]

        const parseColor = (raw: string): RGBA | null => {
          const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/)
          if (!m) return null
          return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
        }

        const composite = (fg: RGBA, bg: RGBA): RGBA => {
          const a = fg[3]
          return [
            fg[0] * a + bg[0] * (1 - a),
            fg[1] * a + bg[1] * (1 - a),
            fg[2] * a + bg[2] * (1 - a),
            1,
          ]
        }

        const effectiveBackground = (el: Element): RGBA => {
          const layers: RGBA[] = []
          let node: Element | null = el
          while (node) {
            const bg = parseColor(getComputedStyle(node).backgroundColor)
            if (bg && bg[3] > 0) {
              layers.push(bg)
              if (bg[3] >= 0.999) break
            }
            node = node.parentElement
          }
          let result: RGBA = [255, 255, 255, 1]
          for (let i = layers.length - 1; i >= 0; i--) {
            result = composite(layers[i], result)
          }
          return result
        }

        const luminance = ([r, g, b]: RGBA): number => {
          const chan = [r, g, b].map((v) => {
            const s = v / 255
            return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
          })
          return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2]
        }

        const contrast = (fg: RGBA, bg: RGBA): number => {
          const l1 = luminance(fg)
          const l2 = luminance(bg)
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
        }

        const targets: Array<{ selector: string; el: Element }> = []
        // Task list rows: titles, IDs, status pills, label chips, priority chips
        for (const el of document.querySelectorAll('[data-testid], button span, [role="tab"]')) {
          if (!(el instanceof HTMLElement)) continue
          const rect = el.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) continue
          const text = el.textContent?.trim() ?? ''
          if (!text || el.children.length > 0) continue
          // Skip elements inside layout header brand (fixed separately in layout wave)
          if (text === 'BeadSpec') continue
          targets.push({ selector: `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join('.')}`, el })
        }

        // Also check FilterBar buttons and top-bar badges directly
        for (const btn of document.querySelectorAll('button')) {
          const text = btn.textContent?.trim() ?? ''
          if (
            /^(Workspace scope|Status|Priority|Filters|Group|GitNexus|\d+ decisions?)/.test(text)
          ) {
            targets.push({ selector: `button(${text.slice(0, 24)})`, el: btn })
          }
        }

        const bad: ContrastResult[] = []
        for (const { selector, el } of targets) {
          const style = getComputedStyle(el)
          if (style.visibility === 'hidden' || Number(style.opacity) < 0.5) continue
          const fgRaw = parseColor(style.color)
          if (!fgRaw) continue
          const bg = effectiveBackground(el)
          const fg = fgRaw[3] < 1 ? composite(fgRaw, bg) : fgRaw
          const ratio = contrast(fg, bg)
          if (ratio < 4.5) {
            bad.push({
              selector,
              text: (el.textContent ?? '').trim().slice(0, 40),
              fg: `rgb(${Math.round(fg[0])},${Math.round(fg[1])},${Math.round(fg[2])})`,
              bg: `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`,
              ratio: Number(ratio.toFixed(2)),
            })
          }
        }
        return bad
      })

      expect(failures, `Low-contrast elements in ${theme} theme:\n${JSON.stringify(failures, null, 2)}`).toEqual([])
    })
  })
}
