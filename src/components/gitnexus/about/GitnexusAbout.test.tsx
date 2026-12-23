// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { button, cleanup, click, renderApp } from '../__tests__/harness'
import recorded from './__fixtures__/impact-createReservation.json'
import { EXAMPLE } from './example'
import { GitnexusAbout } from './GitnexusAbout'

afterEach(cleanup)

describe('the worked example', () => {
  it('is what GitNexus really answered', () => {
    const steps = Object.values(recorded.byDepth).map(step => step.map(({ name, filePath }) => ({ name, file: filePath })))
    expect(EXAMPLE.callers).toEqual(steps)
    expect(EXAMPLE.target).toEqual({ name: recorded.target.name, file: recorded.target.filePath })
    expect(EXAMPLE.risk).toBe(recorded.risk)
  })
})

describe('GitnexusAbout', () => {
  it('answers what it is, what a change affects, what it stores and what it may be used for', async () => {
    const { host } = await renderApp(<GitnexusAbout />, {})
    const headings = [...host.querySelectorAll('h2, h3')].map(heading => heading.textContent)
    expect(headings).toEqual([
      'GitNexus draws a map of your code',
      'How code becomes a map',
      'Example: what does changing createReservation affect?',
      'What it stores, and where',
      'What the map cannot tell you',
      'Free for noncommercial use only',
      'Words you will see',
    ])
    for (const { name } of EXAMPLE.callers.flat()) expect(host.textContent).toContain(name)
    expect(host.textContent).toContain('.gitnexus')
    expect(host.textContent).toContain('PolyForm Noncommercial 1.0.0')
  })

  it('explains the part of the drawing that is chosen', async () => {
    const { host } = await renderApp(<GitnexusAbout />, {})
    const caption = () => host.querySelector('figcaption')!.textContent
    const before = caption()
    await click(button(/^Your code/))
    expect(button(/^Your code/).getAttribute('aria-pressed')).toBe('true')
    expect(caption()).not.toBe(before)
  })

  it('opens the licence in the browser', async () => {
    const { argsOf } = await renderApp(<GitnexusAbout />, {})
    await click(button('Read the licence'))
    expect(argsOf('plugin:opener|open_url')[0]).toMatchObject({ url: 'https://polyformproject.org/licenses/noncommercial/1.0.0' })
  })
})
