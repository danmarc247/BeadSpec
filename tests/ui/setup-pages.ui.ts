import type { Page } from '@playwright/test'
import { auditRegionContrast } from './contrast'
import { ISSUE, expect, issueRow, mainNav, openTab, openView, test, THEMES, type DemoQuery } from './demo'

const setupPage = (page: Page, title: string | RegExp) => page.getByRole('article', { name: title })
const SECTIONS = ['Why it is useful', 'Set it up', 'What it changes', 'Read more']

const openImpact = async (page: Page) => {
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Impact')
}

interface Missing {
  name: string
  query: DemoQuery
  title: RegExp
  open: (page: Page) => Promise<void>
  /** Steps that are already done. */
  done?: number
}

const MISSING: Missing[] = [
  { name: 'OpenSpec, not installed', query: { has: 'no-openspec', openspec: 'off' }, title: /^OpenSpec is not set up in this project/, open: page => openView(page, 'OpenSpec') },
  { name: 'OpenSpec, not in the project', query: { has: 'no-openspec' }, title: /^OpenSpec is not set up in this project/, open: page => openView(page, 'OpenSpec'), done: 1 },
  { name: 'Gas City, not installed', query: { gascity: 'not-installed' }, title: /^Gas City is not installed/, open: page => openView(page, 'Gas City') },
  { name: 'Gas City, without a city', query: { gascity: 'none' }, title: /Gas City|city/, open: page => openView(page, 'Gas City'), done: 1 },
  { name: 'GitNexus, not installed', query: { gitnexus: 'off' }, title: /^GitNexus is not installed/, open: page => openView(page, 'Code flows') },
  { name: 'GitNexus, no index', query: { gitnexus: 'unindexed' }, title: /index/, open: page => openView(page, 'Code flows'), done: 1 },
  { name: 'GitNexus, in an issue', query: { gitnexus: 'off' }, title: /^GitNexus is not installed/, open: openImpact },
  { name: 'Ruflo, for Memory', query: { ruflo: 'off' }, title: /^Ruflo is not installed/, open: page => openView(page, 'Memory') },
  { name: 'Beads, not installed', query: { has: 'nothing', tools: 'missing' }, title: /^Beads is not set up in this project/, open: page => openView(page, 'All') },
  { name: 'Beads, not in the project', query: { has: 'nothing' }, title: /^Beads is not set up in this project/, open: page => openView(page, 'All'), done: 1 },
  { name: 'the tracker', query: { tracker: 'unfinished' }, title: /is not set up yet/, open: page => mainNav(page).getByRole('button', { name: /^(Jira|Linear|GitHub|GitLab)$/ }).click() },
]

test.describe('The setup page of a missing tool', () => {
  for (const { name, query, title, open, done = 0 } of MISSING) {
    test(name, async ({ page, openDemo }) => {
      await openDemo(query)
      await open(page)
      const article = setupPage(page, title)
      await expect(article.getByRole('heading', { level: 3 })).toHaveText(SECTIONS)
      if (done) await expect(article.getByRole('heading', { level: 4, name: '(done)' })).toHaveCount(done)
      await expect(article.getByRole('button', { name: /Help$/ })).toBeVisible()
      await expect(article.getByRole('button', { name: 'Look again' })).toBeEnabled()
    })
  }

  test('installs after a second look at the command', async ({ page, openDemo }) => {
    await openDemo({ has: 'no-openspec', openspec: 'off' })
    await openView(page, 'OpenSpec')
    const article = setupPage(page, /^OpenSpec/)
    await expect(article.getByText('npm install -g @fission-ai/openspec@latest')).toBeVisible()
    await article.getByRole('button', { name: 'Install OpenSpec' }).click()
    await expect(article.getByTestId('tool-command-preview-openspec')).toContainText('npm install -g @fission-ai/openspec@latest')
  })

  test('sets up Beads from the page, and the list opens', async ({ page, openDemo }) => {
    await openDemo({ has: 'nothing' })
    const article = setupPage(page, /^Beads/)
    await article.getByRole('button', { name: 'Set up Beads' }).click()
    await article.getByRole('button', { name: 'Run this command' }).click()
    await expect(page.getByRole('region', { name: 'Issues' })).toBeVisible()
    await expect(mainNav(page).getByRole('button', { name: 'Ready', exact: true })).toBeVisible()
  })

  test('hides its tab, also after a reload, and Settings shows it again', async ({ page, openDemo }) => {
    await openDemo({ has: 'no-openspec' })
    await openView(page, 'OpenSpec')
    await setupPage(page, /^OpenSpec/).getByRole('button', { name: 'Hide this tab' }).click()
    const tab = mainNav(page).getByRole('button', { name: 'OpenSpec', exact: true })
    await expect(tab).toHaveCount(0)
    await page.reload()
    await expect(mainNav(page).getByRole('button', { name: 'All', exact: true })).toBeVisible()
    await expect(tab).toHaveCount(0)
    await page.getByRole('button', { name: 'Choose tabs' }).click()
    await page.getByRole('dialog').getByRole('switch', { name: 'OpenSpec tab' }).click()
    await page.keyboard.press('Escape')
    await expect(tab).toBeVisible()
  })

  test('shows a manager the commands on request', async ({ page, openDemo }) => {
    await openDemo({ has: 'no-openspec' })
    await page.getByRole('button', { name: 'Choose tabs' }).click()
    await page.getByRole('dialog').getByRole('radio', { name: /^For project managers/ }).check({ force: true })
    await page.keyboard.press('Escape')
    await openView(page, 'OpenSpec')
    const article = setupPage(page, /^This project has no written plans yet/)
    const command = article.getByText(/openspec init/)
    await expect(command).toBeHidden()
    await article.getByText('For a developer: the command').last().click()
    await expect(command).toBeVisible()
  })

  for (const theme of [...THEMES, 'oled', 'cream'] as const) {
    test(`is readable in the ${theme} theme`, async ({ page, openDemo }) => {
      await openDemo({ theme, has: 'no-openspec', gascity: 'not-installed' })
      for (const view of ['OpenSpec', 'Gas City']) {
        await openView(page, view)
        await expect(page.getByRole('article').getByRole('button', { name: 'Look again' })).toBeVisible()
        await page.waitForTimeout(200)
        const { checked, failures } = await auditRegionContrast(page, 'article')
        expect(checked).toBeGreaterThan(8)
        expect(failures, view).toEqual([])
      }
    })
  }
})
