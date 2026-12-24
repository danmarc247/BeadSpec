// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useProjectStore } from '../../../hooks/useProject'
import { useViewFilterStore } from '../../../stores/viewFilterStore'
import { button, cleanupApps, click, findButton, mockCommands, renderApp, settle } from '../../../test/renderApp'
import { closeChangePrompt, useChangePrompt } from '../../../stores/changePrompt'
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
    await renderApp(<ValidateAllDialog project={PROJECT} onClose={() => {}} onOpen={state => opened.push(state)} onOpenTool={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('1 of 3 have errors')
    await click(button('offline-tablets'))
    expect(opened).toEqual([{ change: 'offline-tablets', section: 'overview' }])
  })

  it('shows an unsupported CLI error cleanly when openspec is missing', async () => {
    mockCommands({
      validate_specs: () => { throw 'The OpenSpec command was not found.' },
    })
    await renderApp(<ValidateAllDialog project={PROJECT} onClose={() => {}} onOpen={() => {}} onOpenTool={() => {}} />)
    await settle()
    expect(document.body.textContent).toContain('The OpenSpec command was not found.')
  })

  it('leads from a mistake in the configuration to the page that shows it', async () => {
    mockCommands({
      validate_specs: () => ({ total: 4, passed: 2, items: [
        { id: 'lifecycle', kind: 'config', valid: false, issues: [{ level: 'ERROR', path: 'lifecycle', line: null, message: 'lifecycle.triggers[1].mode must be auto or suggest' }] },
        { id: 'rules', kind: 'config', valid: false, issues: [{ level: 'ERROR', path: 'rules', line: null, message: 'rules must be a mapping' }] },
      ] }),
    })
    const [opened, tools]: [unknown[], string[]] = [[], []]
    await renderApp(<ValidateAllDialog project={PROJECT} onClose={() => {}} onOpen={state => opened.push(state)} onOpenTool={tool => tools.push(tool)} />)
    await settle()
    expect(document.body.textContent).toContain('Project configuration')
    await click(button('Lifecycle actions'))
    await click(button('rules'))
    expect([opened, tools]).toEqual([[], ['lifecycle', 'configuration']])
  })

  it('checks strictly, and checks the tasks of archived changes', async () => {
    const calls = mockCommands({
      validate_specs: ({ scope }) => (scope as { kind: string }).kind === 'archived'
        ? { total: 2, passed: 1, items: [{ id: '2026-01-02-add-tides', kind: 'change', valid: false, issues: [{ level: 'ERROR', path: 'tasks.md', line: null, message: '2 incomplete tasks (3/5 completed)' }] }] }
        : { total: 1, passed: 1, items: [] },
    })
    const opened: unknown[] = []
    await renderApp(<ValidateAllDialog project={PROJECT} onClose={() => {}} onOpen={state => opened.push(state)} onOpenTool={() => {}} />)
    await settle()
    await click(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await settle()
    await click(document.querySelector<HTMLInputElement>('input[value="archived"]')!)
    await settle()
    expect(calls.filter(call => call.command === 'validate_specs').map(call => call.args.scope))
      .toEqual([{ kind: 'all', strict: false }, { kind: 'all', strict: true }, { kind: 'archived' }])
    expect(document.body.textContent).toContain('1 of 2 archived changes have unfinished tasks.')
    expect(document.body.textContent).toContain('2 of 5 tasks are not ticked.')
    await click(button('2026-01-02-add-tides'))
    expect(opened).toEqual([{ change: '2026-01-02-add-tides', section: 'overview' }])
  })
})

describe('NewChangeDialog', () => {
  it('suggests a valid name, rejects duplicates and creates a change', async () => {
    const calls = mockCommands({
      list_changes: () => [{ name: 'add-berth-reservations', slug: 'add-berth-reservations', is_archived: false, has_proposal: true, has_design: false, has_tasks: false, task_files: [], last_modified: null, specs: [] }],
      list_workflow_schemas: () => [
        { name: 'spec-driven', description: 'Proposal, specs, design, then tasks', artifacts: ['proposal', 'specs', 'design', 'tasks'] },
      ],
      list_presets: () => ({ links: [], problem: null }),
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
    expect(calls.some(call => call.command === 'create_change' && (call.args.change as { name: string }).name === 'show-tide-times')).toBe(true)
    expect(created).toEqual(['show-tide-times'])
  })
})

describe('NewChangeDialog with presets', () => {
  it('names the preset that is used, passes the goal on, and has no preset with a chosen workflow', async () => {
    const calls = mockCommands({
      list_changes: () => [],
      list_workflow_schemas: () => ['spec-driven', 'quick-fix'].map(name => ({ name, description: '', artifacts: ['tasks'] })),
      list_presets: () => ({ links: [{ source: '../ours', commit: null, presets: ['quality', 'security'] }], problem: null }),
      create_change: () => null,
    })
    await renderApp(<NewChangeDialog project={PROJECT} onClose={() => {}} onCreated={() => {}} />)
    await settle()
    const choose = async (id: string, value: string) => {
      const select = document.querySelector<HTMLSelectElement>(`#${id}`)!
      await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })) })
      await settle()
    }
    expect(document.body.textContent).toContain('“quality” sets the workflow')
    setInputValue(document.querySelector<HTMLInputElement>('#new-change-name')!, 'add-tides')
    setInputValue(document.querySelector<HTMLInputElement>('#new-change-goal')!, 'No vessel is turned away')
    await choose('new-change-preset', 'security')
    await click(button('Create change'))
    await choose('new-change-schema', 'quick-fix')
    expect(document.body.textContent).toContain('has no preset')
    expect(calls.find(call => call.command === 'create_change')?.args.change)
      .toEqual({ name: 'add-tides', description: '', goal: 'No vessel is turned away', preset: 'security', schema: null })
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
        onShow={() => {}}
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

  const refused = (code: string, message: string) => ({
    archived_as: null, refusal: { code, message, fix: 'Fix it and rerun.' }, unfinished_tasks: false, merges: [], warnings: [], fingerprint: 'fp-refused',
  })
  const renderRefused = async (code: string, message: string) => {
    mockCommands({ preview_archive: () => refused(code, message) })
    const [shown, closed]: [string[], number[]] = [[], []]
    await renderApp(
      <ArchiveDialog
        project={PROJECT} change="offline-tablets" progress={{ accepted: 0, changed: 0, total: 0, openComments: 0 }}
        onClose={() => closed.push(1)} onShow={part => shown.push(part)} onArchived={() => {}}
      />,
    )
    await settle()
    return { shown, closed }
  }

  it('names the reason of a refusal and leads to what has to be corrected', async () => {
    const { shown, closed } = await renderRefused('archive_validation_failed', "Validation failed for change 'offline-tablets'.")
    expect(document.body.textContent).toContain('The checks of this change found errors.')
    expect(findButton('Archive change')).toBeUndefined()
    expect(button('Archive without the checks…')).toBeTruthy()
    await click(button('Show the checks'))
    expect([shown, closed]).toEqual([['overview'], [1]])
  })

  it('hands a refusal to an agent, and offers to leave the main specs alone', async () => {
    await renderRefused('archive_spec_update_failed', 'berths MODIFIED failed - not found')
    expect(button('Show the requirements')).toBeTruthy()
    expect(button('Archive without changing the specs…')).toBeTruthy()
    await click(button('Prompt for an agent…'))
    expect(useChangePrompt.getState().about).toEqual({ project: PROJECT, change: 'offline-tablets', kind: 'archive', refusal: 'berths MODIFIED failed - not found' })
    closeChangePrompt()
  })

  it('shows what OpenSpec says about a reason that has no own text', async () => {
    await renderRefused('archive_something_new', 'The moon is full.')
    expect(document.body.textContent).toContain('The moon is full.')
    expect(document.body.textContent).toContain('Fix it and rerun.')
    expect(findButton('Archive without the checks…')).toBeUndefined()
  })
})
