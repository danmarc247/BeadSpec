import type { Page } from '@playwright/test'

interface ContrastResult {
  selector: string
  text: string
  fg: string
  bg: string
  ratio: number
  min: number
}

interface AuditSummary {
  checked: number
  failures: ContrastResult[]
}

/** Text below the WCAG AA contrast, in the element with this selector or in the parts of the page every view has. */
export async function auditRegionContrast(page: Page, rootSelector?: string): Promise<AuditSummary> {
  // After a change of theme the colours are still on their way for a moment. One transition
  // can start the next, in an element that inherits the colour, so wait for a few quiet frames.
  await page.evaluate(async () => {
    for (let quiet = 0; quiet < 3;) {
      await new Promise(requestAnimationFrame)
      const isMoving = document.getAnimations().some(a => a instanceof CSSTransition && a.playState === 'running')
      quiet = isMoving ? 0 : quiet + 1
    }
  })
  return page.evaluate((selectorArg): AuditSummary => {
    type RGBA = [number, number, number, number]

    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!

    const parseColor = (raw: string): RGBA | null => {
      if (!raw || raw === 'transparent') return [0, 0, 0, 0]
      const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/)
      if (m) {
        return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])]
      }
      // Handles modern CSS color spaces emitted by Tailwind v4 (oklab, color(srgb ...), color-mix)
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000000'
      ctx.fillStyle = raw
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b, a / 255]
    }

    const effectiveBackground = (el: Element, startParent = false): RGBA => {
      const layerStrings: string[] = []
      let node: Element | null = startParent ? el.parentElement : el
      while (node) {
        const bgStr = getComputedStyle(node).backgroundColor
        const parsed = parseColor(bgStr)
        if (parsed && parsed[3] > 0) {
          layerStrings.push(bgStr)
          if (parsed[3] >= 0.999) break
        }
        node = node.parentElement
      }
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, 1, 1)
      for (let i = layerStrings.length - 1; i >= 0; i--) {
        ctx.fillStyle = layerStrings[i]
        ctx.fillRect(0, 0, 1, 1)
      }
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b, 1]
    }

    const compositeOver = (fgStr: string, bg: RGBA): RGBA => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`
      ctx.fillRect(0, 0, 1, 1)
      ctx.fillStyle = fgStr
      ctx.fillRect(0, 0, 1, 1)
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
      return [r, g, b, 1]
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

    const hasDirectText = (el: Element): boolean =>
      [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()))

    const root = selectorArg ? document.querySelector(selectorArg) : document.body
    if (!root) return { checked: 0, failures: [] }

    const bad: ContrastResult[] = []
    let checked = 0
    const elements = selectorArg
      ? [root, ...root.querySelectorAll('*')]
      : [
          ...root.querySelectorAll(
            '[data-testid], [data-testid] *, [role="tab"], [role="dialog"] *, [data-tour="view-filters"] *',
          ),
          ...[...root.querySelectorAll('button')]
            .filter((btn) =>
              /^(Workspace scope|Status|Priority|Filters|Group|GitNexus|Needs you|Clear)/.test(
                btn.textContent?.trim() ?? '',
              ),
            )
            .flatMap((btn) => [btn, ...btn.querySelectorAll('*')]),
        ]

    const seen = new Set<Element>()
    for (const el of elements) {
      if (seen.has(el) || !(el instanceof HTMLElement)) continue
      seen.add(el)

      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || Number(style.opacity) < 0.5) continue
      if (el.closest('[class*="sr-only"]') || style.clip === 'rect(0px, 0px, 0px, 0px)') continue

      // Check text inputs' non-text border contrast (>= 3:1, WCAG 1.4.11)
      if (el.tagName === 'INPUT' && !(el as HTMLInputElement).disabled) {
        const borderWidth = parseFloat(style.borderTopWidth)
        if (borderWidth > 0) {
          checked++
          const outerBg = effectiveBackground(el, true)
          const borderColor = compositeOver(style.borderTopColor, outerBg)
          const borderRatio = contrast(borderColor, outerBg)
          if (borderRatio < 3) {
            bad.push({
              selector: `input(${el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? 'input'})[border]`,
              text: el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? '',
              fg: `rgb(${borderColor[0]},${borderColor[1]},${borderColor[2]})`,
              bg: `rgb(${outerBg[0]},${outerBg[1]},${outerBg[2]})`,
              ratio: Number(borderRatio.toFixed(2)),
              min: 3,
            })
          }
        }
        continue
      }

      if (el.closest(':disabled, [aria-disabled="true"]')) continue
      if (!hasDirectText(el)) continue

      const directText = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join('')
        .trim()
      if (!directText) continue
      // Skip elements inside layout header brand / project switcher (reserved for layout pass)
      if (!selectorArg && el.closest('header')) continue

      checked++
      const bg = effectiveBackground(el)
      const fg = compositeOver(style.color, bg)
      const ratio = contrast(fg, bg)
      if (ratio < 4.5) {
        bad.push({
          selector: `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join('.')}`,
          text: directText.slice(0, 40),
          fg: `rgb(${fg[0]},${fg[1]},${fg[2]})`,
          bg: `rgb(${bg[0]},${bg[1]},${bg[2]})`,
          ratio: Number(ratio.toFixed(2)),
          min: 4.5,
        })
      }
    }
    return { checked, failures: bad }
  }, rootSelector)
}
