// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ProcessDetail, ProcessSummary, SymbolDetail } from '../../bindings'
import { button, cleanup, click, fixture, gitnexusError, gitnexusStatus, renderApp } from '../gitnexus/__tests__/harness'
import { ProcessBrowser } from './ProcessBrowser'

afterEach(cleanup)

const flows = fixture<ProcessSummary[]>('flows')
const flow = fixture<ProcessDetail>('flow')
const symbol = fixture<SymbolDetail>('symbol')

const handlers = {
  get_gitnexus_status: () => gitnexusStatus(),
  list_gitnexus_processes: () => flows,
  get_gitnexus_process: () => flow,
  get_gitnexus_symbol: () => symbol,
}

describe('ProcessBrowser', () => {
  it('lists flows with their cluster, entry file and length', async () => {
    const { host } = await renderApp(<ProcessBrowser />, handlers)

    expect(host.querySelector('h2')?.textContent ?? host.textContent).toContain('Code flows')
    expect(button(/^Get_task → Parse_json/).textContent).toContain('Commands · src-tauri/src/commands/read.rs')
    expect(button(/^Get_task → Parse_json/).textContent).toContain('10 steps')
  })

  it('opens a flow by its id, also when another one has the same name', async () => {
    const twins = [flows[0], { ...flows[1], name: flows[0].name }]
    const { argsOf } = await renderApp(<ProcessBrowser />, { ...handlers, list_gitnexus_processes: () => twins })

    const rows = [...document.querySelectorAll<HTMLButtonElement>('aside button')]
    expect(rows).toHaveLength(2)
    await click(rows[1])
    expect(argsOf('get_gitnexus_process').map(args => args.processId)).toEqual([flows[1].id])
    expect(rows[1].getAttribute('aria-current')).toBe('true')
    expect(rows[0].getAttribute('aria-current')).toBeNull()
  })

  it('shows every step with its 1-based line', async () => {
    const { host } = await renderApp(<ProcessBrowser />, handlers)
    await click(button(/^Get_task → Parse_json/))

    expect(host.querySelectorAll('main ol > li')).toHaveLength(flow.steps.length)
    for (const step of flow.steps) {
      expect(host.textContent).toContain(`${step.file}:${step.start_line}`)
    }
  })

  it('goes from a step to its symbol, to a caller, and back', async () => {
    const { argsOf, host } = await renderApp(<ProcessBrowser />, handlers)
    await click(button(/^Get_task → Parse_json/))
    await click(button(new RegExp(`^${flow.steps[1].symbol}`)))

    expect(host.textContent).toContain(`Callers (${symbol.callers.length})`)
    expect(host.textContent).toContain(`Calls (${symbol.callees.length})`)
    expect(host.textContent).toContain(`Flows (${symbol.flows.length})`)

    await click(button(new RegExp(`^${symbol.callers[1].name}function`)))
    expect(argsOf('get_gitnexus_symbol').map(args => args.symbolId))
      .toEqual([flow.steps[1].symbol_id, symbol.callers[1].id])

    await click(button('Back to flows'))
    expect(host.querySelectorAll('main ol > li')).toHaveLength(flow.steps.length)
  })

  it('does not call a symbol unused when the index has no callers', async () => {
    const { host } = await renderApp(<ProcessBrowser />, {
      ...handlers,
      get_gitnexus_symbol: () => ({ ...symbol, callers: [] }),
    })
    await click(button(/^Get_task → Parse_json/))
    await click(button(new RegExp(`^${flow.steps[1].symbol}`)))
    expect(host.textContent).toContain('That does not prove nothing uses it')
  })

  it('counts the matches of a filter', async () => {
    const { host } = await renderApp(<ProcessBrowser />, handlers)
    expect(host.textContent).toContain(`${flows.length} of ${flows.length} flows`)

    const select = host.querySelector('select')!
    await act(async () => {
      select.value = 'Commands'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const expected = flows.filter(item => item.cluster === 'Commands').length
    expect(expected).toBeLessThan(flows.length)
    expect(host.textContent).toContain(`${expected} of ${flows.length} flows`)
  })

  it('tells an empty index from a failed read', async () => {
    const empty = await renderApp(<ProcessBrowser />, { ...handlers, list_gitnexus_processes: () => [] })
    expect(empty.host.textContent).toContain('No flows found')
    await cleanup()

    const failed = await renderApp(<ProcessBrowser />, {
      ...handlers,
      list_gitnexus_processes: () => { throw gitnexusError('timeout', 'No answer after 20 seconds') },
    })
    expect(failed.host.textContent).toContain('GitNexus took too long')
    expect(failed.host.textContent).toContain('No answer after 20 seconds')
  })
})
