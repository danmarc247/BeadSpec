// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CitySummary, SectionInfo } from '../../../bindings'
import { HashStateProvider } from '../../../contexts/HashStateContext'
import { parseOptions } from '../../../demo/options'
import { createPackHandlers } from '../../../demo/packs'
import { useProjectStore } from '../../../hooks/useProject'
import { button, cleanupApps, click, mockCommands, renderApp, settle, type IpcCall } from '../../../test/renderApp'
import { PacksPage } from './PacksPage'

const CITY: CitySummary = { name: 'port-city', path: '/work/port-city', registered: true, state: 'running', rigs: [] }
const GC = { found: true, path: '/bin/gc', version: '1.5.3', note: null }
const INFO: SectionInfo = { city_name: 'port-city', city_path: CITY.path, state: 'running', source: 'cli', partial: false, problems: [], needs_details: false }

const text = () => document.body.textContent ?? ''
const hash = () => JSON.parse(decodeURIComponent(window.location.hash.slice(1))) as Record<string, unknown>
const named = (calls: IpcCall[], command: string) => calls.filter(call => call.command === command)

const dialog = () => document.querySelector('[role="dialog"]')
/** The sample city takes a moment, like gc. */
const until = (check: () => unknown) => vi.waitFor(async () => { await settle(); if (!check()) throw new Error('not yet') }, { timeout: 4_000 })

async function show(packs = 'some', { city = CITY as CitySummary | null, open = undefined as string | undefined } = {}) {
  window.location.hash = encodeURIComponent(JSON.stringify({ view: 'gascity', gasCityTab: 'packs', gasCityPack: open }))
  const answers = createPackHandlers(parseOptions(new URLSearchParams({ packs })).packs, () => INFO)
  const calls = mockCommands({
    'plugin:store|load': () => 1, 'plugin:store|get': () => [null, false], 'plugin:store|set': () => null, 'plugin:store|save': () => null,
    get_pack_catalogue: ({ refresh }) => answers.getPackCatalogue(refresh as boolean),
    read_pack_contents: ({ wanted }) => answers.readPackContents(wanted as never),
    list_city_packs: ({ cityPath }) => answers.listCityPacks(cityPath as string),
    preview_pack_change: ({ cityPath, change }) => answers.previewPackChange(cityPath as string, change as never),
    apply_pack_change: ({ cityPath, preview }) => answers.applyPackChange(cityPath as string, preview as string),
    undo_pack_change: ({ cityPath }) => answers.undoPackChange(cityPath as string),
  })
  await renderApp(<HashStateProvider><PacksPage city={city} gc={GC} /></HashStateProvider>)
  await settle()
  await settle()
  return calls
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  useProjectStore.setState({ activeProject: '/work/alpha', activeProjectId: 'alpha', connecting: null })
})
afterEach(cleanupApps)

describe('the list of packs', () => {
  it('explains packs, lists those of the city with updates, and what each one of the registry adds', async () => {
    const calls = await show()
    expect(text()).toContain('is a ready-made addition to a city')
    const own = document.querySelector('[aria-label="Packs of this city"]')!
    expect(own.textContent).toContain('gascity0.1.6Whole cityCalled gc here')
    expect(own.textContent).toContain('Version 0.1.7 is available')
    expect(own.textContent).toContain('superpowers0.1.1Only harbor')
    expect(text()).toContain('2 packs come with Gas City')
    expect(text()).toContain('Checked, all files are complete')
    const slack = document.querySelector('[data-pack="slack-full"]')!.closest('li')!
    expect(slack.textContent).toContain('8 commands')
    expect(slack.textContent).toContain('1 background service')
    expect(slack.textContent).toContain('Runs in the background')
    // All contents with one call, and only what the page needs.
    expect(named(calls, 'read_pack_contents')).toHaveLength(1)
    expect(named(calls, 'get_pack_catalogue').map(call => call.args)).toEqual([{ refresh: false }])
  })

  it('names what is broken and how it is repaired', async () => {
    await show('broken')
    expect(text()).toContain('Something is wrong with the packs of this city')
    expect(text()).toContain('Its downloaded files were changed.')
    expect(button('Repair')).toBeTruthy()
    expect(text()).not.toContain('Checked, all files are complete')
  })

  it('shows the saved list with its age when there is no connection', async () => {
    const calls = await show('saved')
    expect(text()).toContain('There is no connection to the registry. Saved list from 2 days ago')
    expect(document.querySelector('[data-pack="gascity"]')).toBeTruthy()
    await click(button('Read again'))
    expect(named(calls, 'get_pack_catalogue')[1].args).toEqual({ refresh: true })
  })

  it('still shows the packs of the city when the list was never read', async () => {
    await show('unreachable')
    expect(text()).toContain('The list of packs is not available')
    expect(text()).toContain('There is no connection to the registry.')
    const own = document.querySelector('[aria-label="Packs of this city"]')!.textContent
    expect(own).toContain('From https://github.com/')
    expect(own).not.toContain('Not from the registry')
    expect(button('Try again')).toBeTruthy()
  })

  it('works without a city', async () => {
    const calls = await show('some', { city: null })
    expect(document.querySelector('[data-pack="gastown"]')).toBeTruthy()
    expect(text()).not.toContain('In this city')
    expect(named(calls, 'list_city_packs')).toHaveLength(0)
  })
})

describe('the page of one pack', () => {
  it('opens from the list, and goes back to the same entry', async () => {
    await show()
    await click(document.querySelector<HTMLElement>('[data-pack="gastown"]')!)
    expect(hash().gasCityPack).toBe('gastown')
    expect(document.activeElement?.textContent).toBe('gastown')
    expect(text()).toContain('7 agents')
    expect(text()).toContain('The city keeps these agents running. They use your AI account and can cost money.')
    expect(text()).toContain('Every day at 18:00')
    await click(button('All packs'))
    expect(hash().gasCityPack).toBeUndefined()
    expect(document.activeElement?.getAttribute('data-pack')).toBe('gastown')
  })

  it('lists every command that runs automatically, and says when nothing does', async () => {
    await show('some', { open: 'slack-full' })
    expect(text()).toContain('As soon as the city has it')
    expect(text()).toContain('Service slack./adapter/run.sh')
    await cleanupApps()
    await show('some', { open: 'superpowers' })
    expect(text()).toContain('Nothing of this pack starts automatically.')
    expect(text()).toContain('Brings alonggascity')
    expect(text()).toContain('Show all 9 agents')
  })

  it('says when a pack cannot be added, and gives no command then', async () => {
    await show('some', { open: 'demo-user/night-shift' })
    expect(text()).toContain('This pack cannot be added right now')
    expect(text()).toContain('From the community, by demo-user')
    expect(text()).not.toContain('import add')
  })

  it('says that a newer Gas City is needed', async () => {
    await show('some', { open: 'runtime-cloudflare' })
    expect(text()).toContain('This pack needs Gas City 9.0.0 or newer')
  })

  it('says that git is missing', async () => {
    await show('no-git', { open: 'gastown' })
    expect(text()).toContain('BeadSpec+ needs git to look into packs')
  })

  it('answers a name that is not in the registry', async () => {
    await show('some', { open: 'no-such-pack' })
    expect(text()).toContain('no-such-pack is not in the list')
    await click(button('All packs'))
    expect(document.querySelector('[data-pack="gastown"]')).toBeTruthy()
  })
})

describe('changing the packs of a city', () => {
  const start = async (name: string, open?: string, packs = 'some') => {
    const calls = await show(packs, { open })
    await click(button(name))
    await settle()
    return calls
  }

  it('asks where, shows the command and the files, and adds the pack only after a tick', async () => {
    const calls = await start('Add to port-city', 'slack-full')
    expect(dialog()!.textContent).toContain('Gas City allows those only for the whole city')
    expect(named(calls, 'preview_pack_change')).toHaveLength(0)
    await click(button('Show what changes'))
    expect(dialog()!.textContent).toContain('Trying the change in a copy of the settings')
    await until(() => dialog()!.textContent!.includes('The command that BeadSpec+ runs'))
    expect(dialog()!.textContent).toContain('gc --city /work/port-city import add https://github.com/gastownhall/gascity-packs/tree/main/slack-full --name slack-full')
    expect(dialog()!.textContent).toContain('The 2 files that change')
    expect(dialog()!.textContent).toContain('[imports.slack-full]')
    expect(dialog()!.textContent).toContain('Service slackAs soon as the city has it./adapter/run.sh')

    const add = () => [...dialog()!.querySelectorAll('button')].find(entry => entry.textContent === 'Add to port-city')!
    expect(add().disabled).toBe(true)
    await click(dialog()!.querySelector<HTMLElement>('input[type=checkbox]')!)
    expect(add().disabled).toBe(false)
    expect(named(calls, 'apply_pack_change')).toHaveLength(0)
    await click(add())
    await until(() => !dialog())
    expect(named(calls, 'apply_pack_change')).toHaveLength(1)
    await until(() => text().includes('Newest version'))
  })

  it('offers the way back afterwards', async () => {
    const calls = await start('Remove superpowers, Only harbor')
    await until(() => dialog()!.textContent!.includes('gc --city /work/port-city --rig harbor import remove superpowers'))
    // Taking something away starts nothing, so there is nothing to agree to.
    expect(dialog()!.querySelector('input')).toBeNull()
    await click([...dialog()!.querySelectorAll('button')].find(entry => entry.textContent === 'Remove')!)
    await until(() => text().includes('Last change: superpowers removed (Only harbor)'))
    expect(document.querySelector('[aria-label="Packs of this city"]')!.textContent).not.toContain('superpowers')
    await click(button('Undo'))
    await until(() => document.querySelector('[aria-label="Packs of this city"]')!.textContent!.includes('superpowers'))
    expect(named(calls, 'undo_pack_change')).toHaveLength(1)
  })

  it('does not offer a change that the city could not start with', async () => {
    const calls = await start('Update gascity, Whole city', undefined, 'refused')
    await until(() => dialog()!.textContent!.includes('The city could not start with this change'))
    expect(dialog()!.textContent).toContain('requires city agent "harbourmaster"')
    expect([...dialog()!.querySelectorAll('button')].map(entry => entry.textContent)).not.toContain('Update to 0.1.7')
    expect(named(calls, 'apply_pack_change')).toHaveLength(0)
  })

  it('says when a change was taken back', async () => {
    await start('Update gascity, Whole city', undefined, 'taken-back')
    await until(() => dialog()!.textContent!.includes('import upgrade gc'))
    await click(button('Update to 0.1.7'))
    await until(() => dialog()!.textContent!.includes('The change was taken back'))
    expect(dialog()!.textContent).toContain('no space left on device')
  })

  it('repairs broken files', async () => {
    await start('Repair', undefined, 'broken')
    await until(() => dialog()!.textContent!.includes('gc --city /work/port-city import install'))
    await click(button('Download again'))
    await until(() => text().includes('Checked, all files are complete'))
  })

  it('only gives the command for a city on another computer', async () => {
    const calls = await show('some', { open: 'slack-full', city: { ...CITY, path: 'ssh://demo@harbor/work/port-city' } })
    expect(text()).toContain('gc --city /work/port-city import add https://github.com/gastownhall/gascity-packs/tree/main/slack-full --name slack-full')
    expect(text()).not.toContain('Add to port-city')
    expect(named(calls, 'preview_pack_change')).toHaveLength(0)
  })
})
