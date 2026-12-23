// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { TraceSubject } from '../../../bindings'
import { useProjectStore } from '../../../hooks/useProject'
import { PROJECT, button, cleanup, click, queryButton, renderApp } from '../../gitnexus/__tests__/harness'
import { CodeChanges } from '../CodeChanges'
import { commit, commits, HASH, problem, pull, pulls } from './fixtures'

const ISSUE: TraceSubject = { kind: 'issue', id: 'harbor-1.2' }
const show = (handlers: Parameters<typeof renderApp>[1], subject: TraceSubject = ISSUE) =>
  renderApp(<CodeChanges project={PROJECT} subject={subject} />, handlers)

afterEach(cleanup)

describe('linked commits and pull requests', () => {
  it('shows each with the reason it is linked', async () => {
    const { host, argsOf } = await show({
      list_linked_commits: () => commits([commit()]),
      list_linked_pull_requests: () => pulls([pull()]),
    })
    expect(host.textContent).toContain('Reject overlapping reservations')
    expect(host.textContent).toContain('4c1f0aa')
    expect(host.textContent).toContain('The commit message names harbor-1.2')
    expect(host.textContent).toContain('#48')
    expect(host.textContent).toContain('Merged')
    expect(host.textContent).toContain('The description names harbor-1.2')
    expect(argsOf('list_linked_pull_requests')).toEqual([{ projectPath: PROJECT, subject: ISSUE, commits: [HASH] }])
  })

  it('says how a link can be made when there is none', async () => {
    const { host } = await show({ list_linked_commits: () => commits([]), list_linked_pull_requests: () => pulls([]) })
    expect(host.textContent).toContain('No linked commits')
    expect(host.textContent).toContain('when their message names harbor-1.2')
    expect(host.textContent).toContain('No linked pull requests in acme/harbor')
  })

  it('loads the next page only when asked', async () => {
    const page = (offset: number) => Array.from({ length: Math.min(30, 42 - offset) }, (_, i) =>
      commit({ hash: String(offset + i).padStart(40, 'a'), subject: `Commit ${offset + i}` }))
    const { host, argsOf } = await show({
      list_linked_commits: ({ offset }) => commits(page(Number(offset)), { total: 42 }),
      list_linked_pull_requests: () => pulls([]),
    })
    expect(host.textContent).toContain('30 of 42')
    expect(host.textContent).not.toContain('Commit 41')
    await click(button('Show 12 more'))
    expect(host.textContent).toContain('Commit 41')
    expect(queryButton(/^Show .* more/)).toBeUndefined()
    expect(argsOf('list_linked_commits').map(args => args.offset)).toEqual([0, 30])
    // More commits do not ask GitHub again.
    expect(argsOf('list_linked_pull_requests')).toHaveLength(1)
  })

  it('says when results can be missing', async () => {
    const { host } = await show({
      list_linked_commits: () => commits([commit()], { capped: true, beads_error: 'bd is busy' }),
      list_linked_pull_requests: () => pulls([pull()], { capped: true, fork_of: 'upstream/harbor' }),
    })
    expect(host.textContent).toContain('Older commits can be missing')
    expect(host.textContent).toContain('Labels and the external reference could not be read')
    expect(host.textContent).toContain('bd is busy')
    expect(host.textContent).toContain('GitHub has more results')
    expect(host.textContent).toContain('fork of upstream/harbor')
  })

  it('does not mention unreadable labels in a project without Beads', async () => {
    useProjectStore.setState({ capabilities: { has_beads: false, has_openspec: true, has_gas_city: false, has_gitnexus: false, has_git: true, detected_trackers: [] } })
    const { host } = await show({
      list_linked_commits: () => commits([commit()], { beads_error: 'no database' }),
      list_linked_pull_requests: () => pulls([]),
    }, { kind: 'change', name: 'add-berths', slug: 'add-berths' })
    useProjectStore.setState({ capabilities: null })
    expect(host.textContent).toContain('Reject overlapping reservations')
    expect(host.textContent).not.toContain('could not be read')
  })

  it('links to a pull request of another repository without calling it a linked one', async () => {
    const url = 'https://github.com/upstream/harbor/pull/9'
    const { host } = await show({
      list_linked_commits: () => commits([], { other_pull_request: url }),
      list_linked_pull_requests: () => pulls([]),
    })
    expect(host.textContent).toContain('another repository')
    expect(button(`Open ${url}`)).toBeTruthy()
  })
})

describe('when something is missing', () => {
  it('still shows the commits without gh, and tries again on request', async () => {
    let installed = false
    const { host } = await show({
      list_linked_commits: () => commits([commit()]),
      list_linked_pull_requests: () => {
        if (!installed) throw problem('gh_missing', 'Install the GitHub CLI (gh) to see pull requests here.', 'gh: not found')
        return pulls([pull()])
      },
    })
    expect(host.textContent).toContain('Reject overlapping reservations')
    expect(host.textContent).toContain('Install the GitHub CLI')
    expect(host.textContent).toContain('gh: not found')
    expect(host.querySelector('[role=alert]')).toBeNull()
    installed = true
    await click(button('Try again'))
    expect(host.textContent).toContain('No double bookings')
  })

  it('says one thing for a project outside git, and never asks GitHub', async () => {
    const { host, argsOf } = await show({
      list_linked_commits: () => { throw problem('not_a_repository', 'This project is not in a git repository.') },
    })
    expect(host.textContent).toContain('This project is not in a git repository.')
    expect(host.textContent).not.toContain('Pull requests')
    expect(argsOf('list_linked_pull_requests')).toHaveLength(0)
  })

  it('still asks for pull requests when git failed in another way', async () => {
    const { host, argsOf } = await show({
      list_linked_commits: () => { throw problem('failed', 'git could not read the history.', 'fatal: bad object') },
      list_linked_pull_requests: () => pulls([pull()]),
    })
    expect(host.querySelector('[role=alert]')?.textContent).toContain('git could not read the history.')
    expect(host.textContent).toContain('No double bookings')
    expect(argsOf('list_linked_pull_requests')[0].commits).toEqual([])
  })
})
