// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../../../hooks/useProject'
import { useViewFilterStore } from '../../../stores/viewFilterStore'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { ArchiveDialog } from '../ArchiveDialog'
import { NewChangeDialog } from '../NewChangeDialog'
import { SpecsBrowser } from '../SpecsBrowser'
import { ValidateAllDialog } from '../ValidateAllDialog'

const PROJECT = '/projects/harbor'

const MAIN_SPECS = [
  {
    id: 'notifications',
    file: {
      path: 'openspec/specs/notifications/spec.md',
      hash: 'h1',
      text: '# notifications\n\n## Purpose\n\nAlerts for skippers.\n\n## Requirements\n\n### Requirement: Email delivery\n\nThe system SHALL send email.\n',
    },
    changes: ['add-berth-reservations'],
  },
  {
    id: 'vessel-registry',
    file: {
      path: 'openspec/specs/vessel-registry/spec.md',
      hash: 'h2',
      text: '# vessel-registry\n\n## Purpose\n\nRegistered boats.\n\n## Requirements\n\n### Requirement: Hull lookup\n\nThe system SHALL look up vessels.\n',
    },
    changes: [],
  },
  {
    id: 'berth-reservations',
    file: null,
    changes: ['add-berth-reservations'],
  },
]

const setInputValue = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  useProjectStore.setState({ activeProject: PROJECT })
  useViewFilterStore.setState({ projects: {} })
})

afterEach(async () => {
  await cleanupApps()
})

describe('SpecsBrowser', () => {
  it('shows empty state when a project has no specs', async () => {
    mockCommands({
      read_main_specs: () => [],
      'plugin:store|load': () => null,
    })
    const { host } = await renderApp(<SpecsBrowser project={PROJECT} selected={undefined} onNavigate={() => {}} />)
    await settle()
    expect(host.textContent).toContain('No specs yet')
    expect(host.querySelector('[data-tour="view-filters"]')).toBeNull()
  })

  it('shows error state and retries on click', async () => {
    let attempts = 0
    mockCommands({
      read_main_specs: () => {
        attempts++
        if (attempts === 1) throw 'Could not read openspec/specs'
        return MAIN_SPECS
      },
      'plugin:store|load': () => null,
    })
    const { host } = await renderApp(<SpecsBrowser project={PROJECT} selected={undefined} onNavigate={() => {}} />)
    await settle()
    expect(host.textContent).toContain('Could not read the specs')
    await click(button('Try again'))
    expect(attempts).toBe(2)
    expect(host.querySelector('[data-tour="openspec-specs-browser"]')).not.toBeNull()
  })

  it('filters specs with ViewFilterBar and shows NoMatches with Clear filters', async () => {
    mockCommands({
      read_main_specs: () => MAIN_SPECS,
      'plugin:store|load': () => null,
      'plugin:store|set': () => null,
      'plugin:store|save': () => null,
    })
    const { host } = await renderApp(<SpecsBrowser project={PROJECT} selected={undefined} onNavigate={() => {}} />)
    await settle()
    const search = host.querySelector<HTMLInputElement>('input[aria-label="Search specs"]')!
    expect(search).not.toBeNull()

    setInputValue(search, 'no-such-spec')
    await settle()
    expect(host.textContent).toContain('Nothing matches these filters')
    expect(host.textContent).toContain('3 specs')

    await click(button('Clear filters'))
    expect(search.value).toBe('')
    expect(host.textContent).not.toContain('Nothing matches these filters')
  })
})

describe('ValidateAllDialog', () => {
  it('shows validation errors and jumps to the failing change', async () => {
    mockCommands({
      validate_specs: () => ({
        total: 3,
        passed: 2,
        items: [
          {
            id: 'offline-tablets',
            kind: 'change',
            valid: false,
            issues: [{ level: 'ERROR', path: 'file', line: null, message: 'Change must have at least one delta. No deltas found.' }],
          },
        ],
      }),
    })
    const opened: unknown[] = []
    await renderApp(<ValidateAllDialog project={PROJECT} onClose={() => {}} onOpen={state => opened.push(state)} />)
    await settle()
    expect(document.body.textContent).toContain('1 of 3 have errors')
    await click(button('offline-tablets'))
    expect(opened).toEqual([{ change: 'offline-tablets', section: 'overview' }])
  })

  it('shows an unsupported CLI error cleanly when openspec is missing', async () => {
    mockCommands({
      validate_specs: () => { throw 'The OpenSpec command was not found.' },
    })
    await renderApp(<ValidateAllDialog project={PROJECT} onClose={() => {}} onOpen={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('The OpenSpec command was not found.')
  })
})

describe('NewChangeDialog', () => {
  it('suggests a valid name, rejects duplicates and creates a change', async () => {
    const calls = mockCommands({
      list_changes: () => [{ name: 'add-berth-reservations', slug: 'add-berth-reservations', is_archived: false, has_proposal: true, has_design: false, has_tasks: false, task_files: [], last_modified: null, specs: [] }],
      list_workflow_schemas: () => [
        { name: 'spec-driven', description: 'Proposal, specs, design, then tasks', artifacts: ['proposal', 'specs', 'design', 'tasks'] },
      ],
      create_change: () => null,
    })
    const created: string[] = []
    await renderApp(<NewChangeDialog project={PROJECT} onClose={() => {}} onCreated={name => created.push(name)} />)
    await settle()

    const desc = document.querySelector<HTMLTextAreaElement>('#new-change-description')!
    const nameInput = document.querySelector<HTMLInputElement>('#new-change-name')!
    setInputValue(desc, 'Show tide times on the berth map')
    await settle()
    expect(nameInput.value).toBe('show-tide-times-on-berth')

    setInputValue(nameInput, 'add-berth-reservations')
    await settle()
    expect(document.body.textContent).toContain('already a change with this name')
    expect((button('Create change') as HTMLButtonElement).disabled).toBe(true)

    setInputValue(nameInput, 'show-tide-times')
    await settle()
    await click(button('Create change'))
    expect(calls.some(call => call.command === 'create_change' && call.args.name === 'show-tide-times')).toBe(true)
    expect(created).toEqual(['show-tide-times'])
  })
})

describe('ArchiveDialog', () => {
  it('requires acknowledging unfinished tasks before archiving', async () => {
    const calls = mockCommands({
      preview_archive: () => ({
        archived_as: '2026-11-05-add-berth-reservations',
        refusal: null,
        unfinished_tasks: true,
        merges: [
          {
            id: 'notifications',
            before: '# notifications\n\n## Requirements\n\n### Requirement: Email delivery\n\nSend in 5 min.\n',
            after: '# notifications\n\n## Requirements\n\n### Requirement: Email delivery\n\nSend in 1 min.\n',
          },
        ],
        warnings: [],
        fingerprint: 'fp-123',
      }),
      archive_change: () => '2026-11-05-add-berth-reservations',
    })
    const archived: string[] = []
    await renderApp(
      <ArchiveDialog
        project={PROJECT}
        change="add-berth-reservations"
        progress={{ accepted: 1, changed: 0, total: 3, openComments: 1 }}
        onClose={() => {}}
        onArchived={name => archived.push(name)}
      />,
    )
    await settle()

    expect(document.body.textContent).toContain('2026-11-05-add-berth-reservations')
    expect(document.body.textContent).toContain('Email delivery')
    const archiveBtn = button('Archive change') as HTMLButtonElement
    expect(archiveBtn.disabled).toBe(true)

    const checkbox = document.querySelector<HTMLInputElement>('#archive-unfinished')!
    await click(checkbox)
    expect(archiveBtn.disabled).toBe(false)

    await click(archiveBtn)
    expect(calls.some(call => call.command === 'archive_change' && call.args.fingerprint === 'fp-123')).toBe(true)
    expect(archived).toEqual(['2026-11-05-add-berth-reservations'])
  })

  it('hides Archive change button when OpenSpec refuses the preview', async () => {
    mockCommands({
      preview_archive: () => ({
        archived_as: null,
        refusal: 'Validation failed: Change must have at least one delta.',
        unfinished_tasks: false,
        merges: [],
        warnings: [],
        fingerprint: 'fp-refused',
      }),
    })
    await renderApp(
      <ArchiveDialog
        project={PROJECT}
        change="offline-tablets"
        progress={{ accepted: 0, changed: 0, total: 0, openComments: 0 }}
        onClose={() => {}}
        onArchived={() => {}}
      />,
    )
    await settle()
    expect(document.body.textContent).toContain('OpenSpec would refuse to archive this change.')
    expect(findButton('Archive change')).toBeUndefined()
  })
})
