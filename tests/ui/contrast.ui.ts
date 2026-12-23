import type { Page } from '@playwright/test'
import { expect, issueRow, openTab, openView, test, THEMES, ISSUE } from './demo'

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

async function auditRegionContrast(page: Page, rootSelector?: string): Promise<AuditSummary> {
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
              /^(Workspace scope|Status|Priority|Filters|Group|GitNexus|\d+ decisions?|Clear)/.test(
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

    test('renders task list labels, status pills, priority chips, and filter buttons at >= 4.5:1 WCAG contrast', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await expect(issueRow(page, ISSUE.title)).toBeVisible()
      await issueRow(page, ISSUE.title).click()
      await expect(page.getByText('Two clerks can reserve the same berth')).toBeVisible()

      const initial = await auditRegionContrast(page)
      expect(initial.checked).toBeGreaterThan(10)
      expect(initial.failures, `Low-contrast elements in ${theme} theme:\n${JSON.stringify(initial.failures, null, 2)}`).toEqual([])

      // Activate a FilterBar dropdown so active filter pill, count badge, and popover options are audited too
      await page.getByRole('button', { name: /^Status\b/ }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.getByRole('dialog').getByRole('checkbox', { name: /Open/ }).click()
      const activeBar = await auditRegionContrast(page)
      expect(activeBar.checked).toBeGreaterThan(10)
      expect(
        activeBar.failures,
        `Active FilterBar/popover contrast failures in ${theme} theme:\n${JSON.stringify(activeBar.failures, null, 2)}`,
      ).toEqual([])
    })

    test('renders the coding agents and a change with accessible contrast', async ({ page, openDemo }) => {
      for (const agents of ['mixed', 'no-server']) {
        await openDemo({ theme, agents })
        await page.getByRole('button', { name: 'Settings' }).click()
        await page.getByRole('button', { name: 'Set up: Coding agents' }).click()
        for (const details of await page.getByText(/^What works/).all()) await details.click()
        const change = agents === 'mixed' ? 'Update for OpenCode' : 'Remove BeadSpec from Codex'
        await page.getByRole('button', { name: change }).click()
        await expect(page.getByRole('region', { name: /\?$/ })).toContainText('MCP server')
        const { checked, failures } = await auditRegionContrast(page, '[data-tour=coding-agents]')
        expect(checked).toBeGreaterThan(20)
        expect(failures).toEqual([])
      }
    })

    test('renders the help and the GitNexus pages with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme, gitnexus: 'too-large' })
      await openView(page, 'Code flows')
      await page.getByRole('button', { name: 'Index this project' }).click()
      await expect(page.getByRole('alert')).toBeVisible()
      const setup = await auditRegionContrast(page, '[data-tour=gitnexus-setup]')
      await page.getByRole('button', { name: 'What is GitNexus?', exact: true }).click()
      const about = await auditRegionContrast(page, '[data-tour=gitnexus-about]')
      await page.keyboard.press('F1')
      const topic = await auditRegionContrast(page, '[data-tour=help]')
      await page.getByRole('searchbox', { name: 'Search the help' }).fill('bead')
      const results = await auditRegionContrast(page, '[data-tour=help]')
      for (const { checked, failures } of [setup, about, topic, results]) {
        expect(checked).toBeGreaterThan(5)
        expect(failures).toEqual([])
      }
    })

    test('renders shared ViewFilterBar, FilterMenu (resting, active, open), chips, and NoMatches with accessible contrast', async ({
      page,
      openDemo,
    }) => {
      await openDemo({ theme })
      await openView(page, 'Health')
      await openTab(page, 'Formulas')
      await expect(page.locator('[data-tour="view-filters"]')).toBeVisible()

      // Resting state
      const resting = await auditRegionContrast(page, '[data-tour="view-filters"]')
      expect(resting.checked).toBeGreaterThan(3)
      expect(
        resting.failures,
        `Resting ViewFilterBar contrast failures (${theme}):\n${JSON.stringify(resting.failures, null, 2)}`,
      ).toEqual([])

      // Open FilterMenu, select an option so button enters active state and chips render
      await page.getByRole('button', { name: 'Type' }).click()
      await expect(page.getByRole('dialog', { name: 'Type' })).toBeVisible()
      const popover = await auditRegionContrast(page, '[role="dialog"]')
      expect(popover.checked).toBeGreaterThan(2)
      expect(
        popover.failures,
        `FilterMenu popover contrast failures (${theme}):\n${JSON.stringify(popover.failures, null, 2)}`,
      ).toEqual([])

      await page.getByRole('checkbox', { name: /Workflow/ }).click()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('button', { name: 'Type, 1 selected' })).toBeVisible()

      const active = await auditRegionContrast(page, '[data-tour="view-filters"]')
      expect(active.checked).toBeGreaterThan(5)
      expect(
        active.failures,
        `Active ViewFilterBar contrast failures (${theme}):\n${JSON.stringify(active.failures, null, 2)}`,
      ).toEqual([])

      // Trigger NoMatches state and audit both the filter bar and the NoMatches empty state
      await page.getByRole('textbox', { name: 'Search formulas' }).fill('no-matching-formula-xyz')
      await expect(page.getByText('Nothing matches these filters')).toBeVisible()

      const noMatches = await auditRegionContrast(page, '[data-tour="view-filters"] + div')
      expect(noMatches.checked).toBeGreaterThanOrEqual(3)
      expect(
        noMatches.failures,
        `NoMatches state contrast failures (${theme}):\n${JSON.stringify(noMatches.failures, null, 2)}`,
      ).toEqual([])

      // Also verify Activity ViewFilterBar including DateOptions inputs in the When popover
      await openView(page, 'Activity')
      await expect(page.locator('[data-tour="view-filters"]')).toBeVisible()
      await page.getByRole('button', { name: 'When', exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'When' })).toBeVisible()
      const datePopover = await auditRegionContrast(page, '[role="dialog"]')
      expect(datePopover.checked).toBeGreaterThan(4)
      expect(
        datePopover.failures,
        `Activity date filter popover contrast failures (${theme}):\n${JSON.stringify(datePopover.failures, null, 2)}`,
      ).toEqual([])
    })

    test('renders the dependency graph and its list with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await issueRow(page, ISSUE.title).click()
      await openTab(page, 'Dependencies')
      await expect(page.locator('.react-flow__node-card').first()).toBeVisible()
      const graph = await auditRegionContrast(page, '[data-tour="dependencies"]')
      expect(graph.checked).toBeGreaterThan(15)
      expect(graph.failures, `Dependency graph (${theme}):\n${JSON.stringify(graph.failures, null, 2)}`).toEqual([])

      await page.getByRole('button', { name: 'Show as list' }).click()
      const list = await auditRegionContrast(page, '[data-tour="dependencies"]')
      expect(list.checked).toBeGreaterThan(15)
      expect(list.failures, `Dependency list (${theme}):\n${JSON.stringify(list.failures, null, 2)}`).toEqual([])
    })

    test('renders linked commits and a diff with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme })
      await issueRow(page, ISSUE.title).click()
      await openTab(page, 'Code changes')
      await expect(page.getByText('#48', { exact: true })).toBeVisible()
      const list = await auditRegionContrast(page, '[data-tour="code-changes"]')
      expect(list.checked).toBeGreaterThan(10)
      expect(list.failures, `Code changes list (${theme}):\n${JSON.stringify(list.failures, null, 2)}`).toEqual([])

      await page.getByRole('region', { name: 'Commits' }).getByRole('button', { name: 'Reject overlapping reservations', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Impact of createReservation' })).toBeVisible()
      const diff = await auditRegionContrast(page, '[data-tour="code-changes"]')
      expect(diff.checked).toBeGreaterThan(30)
      expect(diff.failures, `Diff (${theme}):\n${JSON.stringify(diff.failures, null, 2)}`).toEqual([])
    })

    test('renders the agent environment guides and "Open in" with accessible contrast', async ({ page, openDemo }) => {
      await openDemo({ theme, environments: 'on' })
      await issueRow(page, ISSUE.title).click()
      await page.getByRole('button', { name: 'Open in' }).click()
      await expect(page.getByTestId('prompt-preview')).toBeVisible()
      // The button of T3 Code is dimmed until the name of the repository is known.
      await expect(async () => {
        const menu = await auditRegionContrast(page, '[role="dialog"]')
        expect(menu.checked).toBeGreaterThan(5)
        expect(menu.failures, `Open in (${theme}):\n${JSON.stringify(menu.failures, null, 2)}`).toEqual([])
      }).toPass({ timeout: 5_000 })
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Settings' }).click()
      await page.getByRole('button', { name: 'Guides: Agent environments' }).click()
      for (const name of ['T3 Code', 'Paseo', 'Herdr', 'Rex', 'Paradev', 'OpenChamber']) {
        await page.getByRole('button', { name: `Guide for ${name}` }).click()
        await expect(page.getByRole('button', { name: 'Look again' })).toBeVisible()
        const guide = await auditRegionContrast(page, '[role="dialog"]')
        expect(guide.checked).toBeGreaterThan(40)
        expect(guide.failures, `${name} (${theme}):\n${JSON.stringify(guide.failures, null, 2)}`).toEqual([])
      }
    })
  })
}
