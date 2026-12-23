import type { Page } from '@playwright/test'
import { ISSUE, expect, issueRow, openTab, openView, test } from './demo'

const COMMIT = 'Reject overlapping reservations'
const openCodeChanges = async (page: Page) => {
  await issueRow(page, ISSUE.title).click()
  await openTab(page, 'Code changes')
}
const commits = (page: Page) => page.getByRole('region', { name: 'Commits' })
const pulls = (page: Page) => page.getByRole('region', { name: 'Pull requests' })
const files = (page: Page) => page.getByRole('navigation', { name: 'Changed files' })
const openCommit = (page: Page) => commits(page).getByRole('button', { name: COMMIT, exact: true }).click()

test('shows commits and pull requests with the reason they are linked', async ({ page, openDemo }) => {
  await openDemo()
  await openCodeChanges(page)
  await expect(commits(page).getByText('The commit message names harbor-9k2.2').first()).toBeVisible()
  await expect(pulls(page).getByText('#48')).toBeVisible()
  await expect(pulls(page).getByText('Merged')).toBeVisible()
  await expect(pulls(page).getByText('Contains the linked commit')).toBeVisible()
  // harbor-9k2.1 and harbor-9k2.3 have pull requests of their own.
  await expect(pulls(page).getByText(/#45|#51/)).toHaveCount(0)
})

test('reads a commit file by file', async ({ page, openDemo }) => {
  await openDemo()
  await openCodeChanges(page)
  await openCommit(page)
  await expect(page.getByRole('region', { name: 'Changes in src/api/reservations.ts' })).toContainText('mapConstraintError(error, conflict)')

  await files(page).getByRole('button', { name: /^reservations\.ts.*src\/db/ }).click()
  await expect(page.getByText('Renamed from src/db/reservationStore.ts')).toBeVisible()
  await files(page).getByRole('button', { name: /^berth-conflict\.png/ }).click()
  await expect(page.getByText('This is a binary file')).toBeVisible()
  await files(page).getByRole('button', { name: /^check-overlaps\.sh/ }).click()
  await expect(page.getByText('100644 → 100755')).toBeVisible()
  await files(page).getByRole('button', { name: /^reservations\.json/ }).click()
  await expect(page.getByText('First 2,000 of 48,120 lines shown.')).toBeVisible()
})

test('reads a pull request', async ({ page, openDemo }) => {
  await openDemo()
  await openCodeChanges(page)
  await pulls(page).getByRole('button', { name: COMMIT, exact: true }).click()
  await expect(page.getByText('feat/reservation-conflicts → main')).toBeVisible()
  await expect(files(page).getByRole('button', { name: /^errors\.ts/ })).toBeVisible()
})

test('works with the keyboard and never changes the open issue', async ({ page, openDemo }) => {
  await openDemo()
  await openCodeChanges(page)
  const row = commits(page).getByRole('button', { name: COMMIT, exact: true })
  await row.press('Enter')
  const changes = page.getByRole('region', { name: 'Changes in src/api/reservations.ts' })
  await expect(changes).toBeFocused()
  await expect(changes).toContainText('findOverlap')
  await page.keyboard.press('n')
  await page.keyboard.press('n')
  await expect(page.getByRole('rowheader', { name: /^Lines 39/ })).toBeFocused()

  await files(page).getByRole('button', { name: /^reservations\.ts.*src\/api/ }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('region', { name: 'Changes in src/api/errors.ts' })).toBeVisible()
  await expect(files(page).getByRole('button', { name: /^errors\.ts/ })).toBeFocused()

  await page.keyboard.press('Escape')
  await expect(row).toBeFocused()
  await expect(page.getByRole('heading', { name: ISSUE.title })).toBeVisible()
})

test('goes from a changed symbol to its impact and back to the same file', async ({ page, openDemo }) => {
  await openDemo()
  await openCodeChanges(page)
  await openCommit(page)
  await files(page).getByRole('button', { name: /^errors\.ts/ }).click()
  await page.getByRole('button', { name: 'Impact of mapConstraintError' }).click()
  await expect(page.getByRole('region', { name: 'Used by' })).toBeVisible()
  await openTab(page, 'Code changes')
  await page.getByRole('button', { name: 'Code flows of mapConstraintError' }).click()
  await expect(page.getByRole('heading', { name: 'mapConstraintError' })).toBeVisible()
})

test('has no symbol links without a code index', async ({ page, openDemo }) => {
  await openDemo({ gitnexus: 'off' })
  await openCodeChanges(page)
  await openCommit(page)
  await expect(page.getByText('findOverlap').first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Impact|Code flows) of/ })).toHaveCount(0)
})

for (const [gh, message] of [
  ['missing', 'Install the GitHub CLI (gh)'],
  ['signed-out', 'gh auth login'],
  ['offline', 'GitHub cannot be reached'],
  ['not-github', 'git.example.com'],
] as const) {
  test(`still shows commits when gh is ${gh}`, async ({ page, openDemo }) => {
    await openDemo({ gh })
    await openCodeChanges(page)
    await expect(pulls(page).getByText(message).first()).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(commits(page).getByText(COMMIT, { exact: true })).toBeVisible()
  })
}

test('says that a project has no git history', async ({ page, openDemo }) => {
  await openDemo({ git: 'none' })
  await openCodeChanges(page)
  await expect(page.getByText('This project is not in a git repository.')).toBeVisible()
  await expect(pulls(page)).toHaveCount(0)
})

test('loads a long list in pages', async ({ page, openDemo }) => {
  await openDemo({ commits: 40 })
  await openCodeChanges(page)
  await expect(commits(page).getByText('30 of 43')).toBeVisible()
  await commits(page).getByRole('button', { name: 'Show 13 more' }).click()
  await expect(commits(page).getByText('Tidy the reservation tests, part 40 (harbor-9k2.2)')).toBeVisible()
})

test('shows what belongs to an OpenSpec change', async ({ page, openDemo }) => {
  await openDemo()
  await openView(page, 'OpenSpec')
  await page.getByRole('button', { name: 'Review add-berth-reservations' }).click()
  await openTab(page, 'Code changes')
  await expect(commits(page).getByText('Changes files in openspec/changes/add-berth-reservations')).toBeVisible()
  await expect(pulls(page).getByText('#51')).toBeVisible()
  await commits(page).getByRole('button', { name: 'Propose berth reservations' }).click()
  await expect(page.getByText('Clerks reserve berths in the app instead of on paper.')).toBeVisible()
  await page.getByRole('button', { name: 'Code changes', exact: true }).click()
  await expect(commits(page)).toBeVisible()
})

test('has no sideways scroll in a narrow window', async ({ page, openDemo }) => {
  await page.setViewportSize({ width: 800, height: 700 })
  await openDemo()
  await openCodeChanges(page)
  await openCommit(page)
  const changes = page.getByRole('region', { name: 'Changes in src/api/reservations.ts' })
  await expect(changes).toContainText('findOverlap')
  expect(await changes.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
})
