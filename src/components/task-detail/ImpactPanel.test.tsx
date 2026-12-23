// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { GitnexusImpact, TaskDetail } from '../../bindings'
import {
  PROJECT, button, cleanup, click, fixture, gitnexusError, gitnexusStatus, renderApp, settle,
} from '../gitnexus/__tests__/harness'
import { ImpactPanel } from './ImpactPanel'

afterEach(cleanup)

type Found = Extract<GitnexusImpact, { status: 'found' }>
const found = fixture<Found>('impact')
const ambiguous = fixture<Extract<GitnexusImpact, { status: 'ambiguous' }>>('impact-ambiguous')

function renderPanel(impact: (args: Record<string, unknown>) => unknown) {
  return renderApp(
    <ImpactPanel task={{ id: 'app-1' } as TaskDetail} project={PROJECT} paneId="main" />,
    {
      get_gitnexus_status: () => gitnexusStatus(),
      get_git_refs_for_issue: () => ({ branch: null, commits: [], diff: '' }),
      run_gitnexus_impact: impact,
    },
  )
}

async function search(name: string) {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Symbol name"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, name)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => input.form!.requestSubmit())
  await settle()
}

describe('ImpactPanel', () => {
  it('shows both directions, grouped by distance', async () => {
    const { host } = await renderPanel(() => found)
    await search(found.symbol.name)

    expect(host.textContent).toContain('Critical risk')
    expect(host.textContent).toContain(`Used by (${found.upstream.total})`)
    expect(host.textContent).toContain(`Uses (${found.downstream.total})`)
    const usedBy = host.querySelector('section[aria-label="Used by"]')!
    expect([...usedBy.querySelectorAll('summary')].map(summary => summary.textContent)).toEqual([
      'Directly (8)', 'Through 1 other symbol (15)', 'Through 2 other symbols (22)',
    ])
    expect(host.textContent).toContain('Test files are left out.')
  })

  it('says when a group or the analysis is cut short', async () => {
    const [direct] = found.upstream.depths
    const { host } = await renderPanel(() => ({
      ...found,
      upstream: { ...found.upstream, partial: true, depths: [{ ...direct, total: 106 }] },
    }))
    await search(found.symbol.name)

    expect(host.textContent).toContain(`Showing ${direct.symbols.length} of 106.`)
    expect(host.textContent).toContain('finished only part of this analysis')
  })

  it('never reads missing callers as proof that nothing calls the symbol', async () => {
    const unknown = fixture<Found>('impact-unknown-risk')
    const { host } = await renderPanel(() => unknown)
    await search(unknown.symbol.name)

    expect(host.textContent).toContain('Risk unknown')
    expect(host.textContent).toContain(unknown.upstream.risk_note!)
    expect(host.textContent).toContain('That does not prove nothing uses it.')
    expect(host.textContent).not.toMatch(/nothing calls this|low risk/i)
  })

  it('asks which symbol is meant and analyzes the one picked', async () => {
    const { argsOf, host } = await renderPanel(({ symbolId }) => (symbolId ? found : ambiguous))
    await search('new')

    expect(host.textContent).toContain('9 symbols are named new')
    expect(host.textContent).toContain('Showing 6 of 9.')
    const [, second] = ambiguous.candidates
    await click(button(new RegExp(`${second.symbol.file}:${second.line}`)))
    expect(argsOf('run_gitnexus_impact')).toEqual([
      { projectPath: PROJECT, symbol: 'new', symbolId: null },
      { projectPath: PROJECT, symbol: 'new', symbolId: second.symbol.id },
    ])
    expect(host.textContent).toContain(`Used by (${found.upstream.total})`)
  })

  it('shows an unknown name as missing from the index, not as an error', async () => {
    const { host } = await renderPanel(() => { throw gitnexusError('not_found', 'No symbol is named nope') })
    await search('nope')
    expect(host.textContent).toContain('Not in the index')
    expect(host.textContent).toContain('No symbol is named nope')
  })
})
