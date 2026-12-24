import type { CliCatalogue } from '../bindings'
import gc from '../../src-tauri/src/cli/gc.json'
import { HashStateProvider } from '../contexts/HashStateContext'
import running from '../components/gas-city/fixtures/running.json'
import { GasCityView } from '../components/gas-city/GasCityView'
import { ToastContainer } from '../components/ui/Toast'
import { button, click, mockCommands, renderApp, settle } from './renderApp'

type Answer = (args: Record<string, unknown>) => unknown

/** Shows one tab of the recorded city. Returns the arguments of the calls to a command. */
export async function showCity(tab: string, answers: Record<string, unknown> = {}, base: Record<string, unknown> = running) {
  window.location.hash = encodeURIComponent(JSON.stringify({ view: 'gascity', gasCityTab: tab }))
  const all = {
    change_city: null, power_city: null, write_to_session: 'sent', send_city_mail: null, reply_to_city_mail: true, mark_city_mail: null,
    list_cli_commands: gc as unknown as CliCatalogue, ...base, ...answers,
  }
  const calls = mockCommands(Object.fromEntries(Object.entries(all).map(([command, answer]) =>
    [command, typeof answer === 'function' ? answer as Answer : () => answer])))
  await renderApp(<HashStateProvider><GasCityView /><ToastContainer /></HashStateProvider>)
  await settle()
  return (command: string) => calls.filter(call => call.command === command).map(call => call.args)
}

/** Opens a menu and chooses an entry. */
export async function chooseFrom(menu: string | RegExp, item: string) {
  await click(button(menu))
  const entry = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find(element => element.textContent === item)
  if (!entry) throw new Error(`No entry ${item}`)
  await click(entry)
}
