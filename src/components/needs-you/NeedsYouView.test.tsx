// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import type { ChangeOutcome, CityNeeds, IssueChange, IssueState, NeedsYou, NeedsYouItem, ReplyItem, SeenIssue, SessionQuestion } from '../../bindings'
import cityFixture from '../gas-city/fixtures/running.json'
import { HARBOR, PROJECT, click, closeApp, find, focus, press, renderApp, settle, text, type as typeText, type Handlers } from '../../test/app'

afterEach(closeApp)

const VIEW = { view: 'needs-you' }
const issue = (id: string, fields: Partial<NeedsYouItem> = {}): NeedsYouItem => ({
  kind: 'question', id, title: `Title of ${id}`, issue_type: 'task', status: 'open', assignee: null, priority: 2, due_at: null,
  since: '2026-12-01T00:00:00Z', holds: 0, text: 'What should happen?', reason: null, circle: [], finished_children: 0, ...fields,
})
const needs = (items: NeedsYouItem[], fields: Partial<NeedsYou> = {}): NeedsYou => ({ items, put_off: [], waiting_total: 0, revision: 1, ...fields })
const DECISION = issue('h-1', {
  holds: 2,
  text: 'Which berth rule?\n\n## Options\n\n- **Fixed berths**: simple\n- **Free berths**: more work',
})

type Asked = { issues: SeenIssue[]; change: IssueChange }
/** Answers of the shared commands that change issues. What bd does with them is tested against the real bd. */
const changing = ({ onChange = () => {}, onUndo = () => {} }: { onChange?: () => void; onUndo?: () => void } = {}): Handlers => ({
  change_issues: args => {
    const { issues: [{ id, status, priority, assignee }], change } = args as unknown as Asked
    const state: IssueState = { id, issue_type: 'task', status, priority, assignee, labels: [], defer_until: null, close_reason: null, revision: '1', updated_at: null, value: null }
    onChange()
    const to = change.kind === 'put_off' ? 'deferred' : change.kind === 'close' ? 'closed' : 'open'
    return [{ id, outcome: { kind: 'changed', before: state, after: { ...state, status: to, revision: '2' } } }]
  },
  undo_issue_change: ({ before }) => { onUndo(); return { kind: 'undone', now: before } },
})
const refusing = (outcome: ChangeOutcome): Handlers => ({ change_issues: () => [{ id: 'h-1', outcome }] })

/** A backend that remembers what is still in the list. */
function backend(items: NeedsYouItem[], more: Handlers = {}): Handlers {
  const open = new Map(items.map(item => [item.id, item]))
  return {
    get_needs_you: () => needs([...open.values()]),
    answer_question: ({ issueId }) => { open.delete(String(issueId)); return { kind: 'done' } },
    ...changing(),
    ...more,
  }
}

const list = () => document.querySelector<HTMLElement>('[data-tour="needs-you-list"]')!
const listed = () => [...list().querySelectorAll('[data-need]')].map(el => el.querySelector('.line-clamp-2')?.textContent)
const heading = () => document.querySelector('article h2')?.textContent
const box = (within: ParentNode = document) => within.querySelector<HTMLTextAreaElement>('article textarea')!
const navEntry = () => find('nav[aria-label="Main views"] button', /^Needs you/)
const asked = (app: { calls: Array<{ command: string; args: Record<string, unknown> }> }, command: string) =>
  app.calls.filter(call => call.command === command).map(call => call.args)

describe('the list', () => {
  it('orders by what to do, then by what is held up, and counts in the navigation', async () => {
    await renderApp({
      hash: VIEW,
      handlers: backend([
        issue('h-4', { kind: 'finished', finished_children: 2 }), issue('h-3', { kind: 'quiet' }), DECISION, issue('h-2'), issue('h-5', { holds: 3 }),
      ]),
    })
    expect(listed()).toEqual(['h-5', 'h-2', 'h-1', 'h-3', 'h-4'].map(id => `Title of ${id}`))
    expect([...list().querySelectorAll('h3')].map(el => el.firstChild?.textContent)).toEqual(['Answer', 'Decide', 'Repair', 'Close'])
    expect(navEntry().getAttribute('aria-label')).toBe('Needs you, 5 items')
    expect(heading()).toBe('Title of h-5')
  })

  it('says when nothing waits, without a count', async () => {
    await renderApp({ hash: VIEW })
    expect(text()).toContain('Nothing waits for you')
    expect(navEntry().textContent).toBe('Needs you')
  })

  it('keeps the other sources when one fails, and can ask again', async () => {
    let fails = true
    const app = await renderApp({
      hash: VIEW,
      handlers: { ...backend([DECISION]), list_replies: () => { if (fails) throw 'the database is locked'; return { items: [], unchecked: 0 } } },
    })
    expect(listed()).toEqual(['Title of h-1'])
    expect(text()).toContain('Replies could not be loaded.')
    expect(text()).toContain('the database is locked')
    fails = false
    await click(find('button', 'Try again: Replies'))
    expect(text()).not.toContain('Replies could not be loaded.')
    expect(asked(app, 'list_replies').length).toBe(2)
  })

  it('does not call an empty list complete while a source fails', async () => {
    await renderApp({ hash: VIEW, handlers: { get_needs_you: () => { throw 'no database' } } })
    expect(text()).toContain('Not everything could be checked')
    expect(text()).not.toContain('Nothing waits for you.')
  })

  it('shows work that waits for other work apart, and reads it only when opened', async () => {
    const app = await renderApp({
      hash: VIEW,
      handlers: {
        ...backend([]),
        get_needs_you: () => needs([DECISION, issue('h-2')], { waiting_total: 1 }),
        list_waiting_work: () => [{ id: 'h-9', title: 'Print the plan', priority: 2, waits_for: [{ id: 'h-1', title: 'Title of h-1' }], waits_for_total: 1, needs_you: 'h-1' }],
      },
    })
    expect(asked(app, 'list_waiting_work')).toEqual([])
    await click(find('button', /^Waiting for other work/))
    expect(list().textContent).toContain('Print the plan')
    expect(navEntry().getAttribute('aria-label')).toBe('Needs you, 2 items')
    expect(heading()).toBe('Title of h-2')
    await click(find('button', 'Show what needs you first'))
    expect(heading()).toBe('Title of h-1')
  })

  it('filters, and tells a search without a match from an empty list', async () => {
    await renderApp({ hash: VIEW, handlers: backend([DECISION, issue('h-2')]) })
    await typeText(document.querySelector<HTMLInputElement>('[data-tour="needs-you"] input')!, 'h-2')
    await settle(60)
    expect(listed()).toEqual(['Title of h-2'])
    await typeText(document.querySelector<HTMLInputElement>('[data-tour="needs-you"] input')!, 'zzz')
    await settle(60)
    expect(listed()).toEqual([])
    expect(text()).not.toContain('Nothing waits for you')
  })
})

describe('answering a question', () => {
  it('hands back by default, then opens the next one and moves the focus there', async () => {
    const app = await renderApp({ hash: VIEW, handlers: backend([issue('h-1'), issue('h-2'), issue('h-3')]) })
    await typeText(box(), 'Go on with it.')
    await click(find('button', 'Answer and hand back'))
    expect(asked(app, 'answer_question')).toEqual([{ projectPath: PROJECT, issueId: 'h-1', text: 'Go on with it.', then: 'hand_back', commentAdded: false }])
    expect(heading()).toBe('Title of h-2')
    expect(document.activeElement?.textContent).toBe('Title of h-2')
    expect(box().value).toBe('')
    // The comment stays, so there is nothing to undo.
    expect(text()).toContain('Answered. h-1 is open for work again.')
    expect(text()).not.toContain('Undo')
  })

  it('closes with the chosen option, and offers to reopen instead of an undo', async () => {
    const app = await renderApp({ hash: VIEW, handlers: backend([DECISION]) })
    expect(find('button', 'Answer and close').hasAttribute('disabled')).toBe(true)
    // The list is only shown as choices. The original can still be read.
    const original = find('details', /Show the original text/)
    expect(original.textContent).toContain('Options')
    expect(document.querySelector('article')?.textContent?.replace(original.textContent ?? '', '')).not.toContain('Options')
    await click(find('label', /^Free berths/).querySelector('input')!)
    await typeText(box(), 'Clerks asked for it.')
    await click(find('button', 'Answer and close'))
    expect(asked(app, 'answer_question')[0]).toMatchObject({ text: 'Free berths\n\nClerks asked for it.', then: 'close' })
    expect(text()).not.toContain('Undo')
    await click(find('button', 'Reopen'))
    expect(asked(app, 'change_issues')[0]).toMatchObject({ issues: [{ id: 'h-1', status: 'closed' }], change: { kind: 'status', status: 'open' } })
  })

  it('takes an own answer under Other, and plain text has no options', async () => {
    const app = await renderApp({ hash: VIEW, handlers: backend([DECISION]) })
    await click(find('label', /^Other/).querySelector('input')!)
    await typeText(box(), 'Neither')
    await click(find('button', 'Answer and close'))
    expect(asked(app, 'answer_question')[0]).toMatchObject({ text: 'Neither' })
    await closeApp()
    await renderApp({ hash: VIEW, handlers: backend([issue('h-2', { text: 'Fixed or free berths?' })]) })
    expect(document.querySelector('fieldset')).toBeNull()
  })

  it('keeps the text after a failure, and does not write the comment twice', async () => {
    let attempt = 0
    const app = await renderApp({
      hash: VIEW,
      handlers: backend([issue('h-1')], {
        answer_question: () => {
          attempt += 1
          if (attempt === 1) throw 'the database is locked'
          return attempt === 2 ? { kind: 'comment_only', error: 'label failed' } : { kind: 'done' }
        },
      }),
    })
    await typeText(box(), 'Yes')
    await click(find('button', 'Answer and hand back'))
    expect(box().value).toBe('Yes')
    expect(find('article [role=alert]', /the database is locked/)).toBeTruthy()
    await click(find('button', 'Answer and hand back'))
    expect(box().value).toBe('Yes')
    expect(text()).toContain('Your answer is saved as a comment')
    await click(find('button', 'Answer and hand back'))
    expect(asked(app, 'answer_question').map(args => args.commentAdded)).toEqual([false, false, true])
  })

  it('keeps the text when somebody else was faster', async () => {
    let isOpen = true
    await renderApp({
      hash: VIEW,
      handlers: {
        get_needs_you: () => needs(isOpen ? [issue('h-1'), issue('h-2')] : [issue('h-2')]),
        answer_question: () => { isOpen = false; return { kind: 'not_waiting', status: 'closed' } },
      },
    })
    await typeText(box(), 'A long answer')
    await click(find('button', 'Answer and hand back'))
    expect(heading()).toBe('Title of h-1')
    expect(text()).toContain('This does not wait for you any more.')
    expect(document.querySelector('article')?.textContent).toContain('A long answer')
    await click(find('[data-need]', /h-2/))
    expect(list().textContent).toContain('Unsent answers')
    expect(list().textContent).toContain('A long answer')
    await click(find('button', 'Discard the unsent answer to h-1'))
    expect(list().textContent).not.toContain('Unsent answers')
  })

  it('asks before it closes without an answer', async () => {
    const app = await renderApp({ hash: VIEW, handlers: backend([issue('h-1')], { close_question: () => ({ kind: 'done' }) }) })
    await click(find('button', 'Close without an answer'))
    expect(asked(app, 'close_question')).toEqual([])
    expect(document.activeElement?.textContent).toBe('Keep it open')
    await click(find('button', 'Keep it open'))
    expect(document.activeElement?.textContent).toBe('Close without an answer')
    await click(find('button', 'Close without an answer'))
    await click(find('button', 'Close issue'))
    expect(asked(app, 'close_question').length).toBe(1)
  })
})

describe('while an answer is on its way', () => {
  function slowBackend() {
    let finish = () => {}
    const handlers = backend([issue('h-1'), issue('h-2'), issue('h-3')], {
      answer_question: () => new Promise(resolve => { finish = () => resolve({ kind: 'done' }) }),
    })
    return { handlers, finish: async () => { finish(); await settle(10) } }
  }

  it('leaves somebody alone who has gone on to another item', async () => {
    const { handlers, finish } = slowBackend()
    await renderApp({ hash: VIEW, handlers })
    await typeText(box(), 'Yes')
    await click(find('button', 'Answer and hand back'))
    await click(find('[data-need]', /h-3/))
    await focus(find('[data-need]', /h-3/))
    await finish()
    expect(heading()).toBe('Title of h-3')
    expect(document.activeElement?.getAttribute('data-need')).toBe('issue:h-3')
  })

  it('does not send it again after the view was left and opened again', async () => {
    const { handlers, finish } = slowBackend()
    const app = await renderApp({ hash: VIEW, handlers })
    await typeText(box(), 'Yes')
    await click(find('button', 'Answer and hand back'))
    await click(find('nav[aria-label="Main views"] button', 'Activity'))
    await click(navEntry())
    expect(heading()).toBe('Title of h-1')
    expect(find('button', 'Answer and hand back').hasAttribute('disabled')).toBe(true)
    await press({ key: 'Enter', code: 'Enter', ctrlKey: true }, box())
    await finish()
    expect(asked(app, 'answer_question').length).toBe(1)
  })

  it('gives the focus back when it fails', async () => {
    await renderApp({
      hash: VIEW,
      handlers: backend([issue('h-1')], {
        // Browsers take the focus from a button that is disabled; jsdom does not.
        answer_question: () => { (document.activeElement as HTMLElement).blur(); throw 'locked' },
      }),
    })
    await typeText(box(), 'Yes')
    await focus(find('button', 'Answer and hand back'))
    await click(find('button', 'Answer and hand back'))
    expect(document.activeElement?.textContent).toBe('Answer and hand back')
  })
})

describe('stuck work', () => {
  it('is opened for others only as it was shown, and keeps typed text', async () => {
    const app = await renderApp({ hash: VIEW, handlers: backend([issue('h-1', { kind: 'quiet', status: 'in_progress', assignee: 'agent' })]) })
    await typeText(box(), 'Half a thought')
    await click(find('button', 'Open it for others'))
    const shown = { is_question: false, updated_at: '2026-12-01T00:00:00Z' }
    expect(asked(app, 'change_issues')).toMatchObject([{ issues: [{ status: 'in_progress', assignee: 'agent', shown }], change: { kind: 'release' } }])
    expect(text()).toContain('h-1: open for others again')
    await click(find('button', 'Undo'))
    expect(asked(app, 'undo_issue_change')).toMatchObject([{ before: { status: 'in_progress', assignee: 'agent' } }])
    expect(document.body.textContent).toContain('Half a thought')
  })

  it('says so when somebody else was faster, and stays where it is', async () => {
    await renderApp({ hash: VIEW, handlers: { ...backend([issue('h-1', { kind: 'blocked', status: 'blocked' })]), ...refusing({ kind: 'conflict', now: null }) } })
    await click(find('button', 'Let work go on'))
    expect(text()).toContain('h-1 no longer exists.')
    expect(heading()).toBe('Title of h-1')
  })

  it('shows what keeps finished work from closing, and closes nothing by itself', async () => {
    const refusal = { blockers: ['h-7'], open_children: [], held_by: null }
    const app = await renderApp({
      hash: VIEW,
      handlers: { ...backend([issue('h-1', { kind: 'finished', finished_children: 2 })]), ...refusing({ kind: 'failed', error: 'blocked', refusal }) },
    })
    await click(find('button', 'Close issue'))
    expect(find('[role=dialog]', /Close anyway\?/).textContent).toContain('h-7')
    expect(asked(app, 'change_issues')).toHaveLength(1)
    expect(listed()).toEqual(['Title of h-1'])
  })
})

describe('putting off', () => {
  it('sets a day, undoes exactly that, and brings back what is put off', async () => {
    let isPutOff = false
    const app = await renderApp({
      hash: VIEW,
      handlers: {
        get_needs_you: () => isPutOff
          ? needs([], { put_off: [{ id: 'h-1', title: 'Title of h-1', until: '2099-01-02T00:00:00Z', is_question: true }] })
          : needs([issue('h-1')]),
        ...changing({ onChange: () => { isPutOff = !isPutOff }, onUndo: () => { isPutOff = false } }),
      },
    })
    await click(find('button', 'Put off until…'))
    await click(find('button', /^Tomorrow/))
    const [{ issues: [seen], change }] = asked(app, 'change_issues') as unknown as Asked[]
    // A question that somebody answers in the meantime is not put off.
    expect(seen.shown?.is_question).toBe(true)
    expect(change).toEqual({ kind: 'put_off', until: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) })
    expect(listed()).toEqual([])
    await click(find('button', /^Put off1/))
    expect(list().textContent).toContain('Until')
    // The same undo as everywhere else in the app.
    await press({ key: 'z', code: 'KeyZ', ctrlKey: true })
    expect(asked(app, 'undo_issue_change')).toHaveLength(1)
    expect(listed()).toEqual(['Title of h-1'])

    await click(find('button', 'Put off until…'))
    await click(find('button', /^In two weeks/))
    await click(find('button', 'Bring back now: Title of h-1'))
    expect(asked(app, 'change_issues')[2]).toMatchObject({ issues: [{ id: 'h-1', status: 'deferred' }], change: { kind: 'status', status: 'open' } })
    // The button is gone with its row.
    expect(document.activeElement).toBe(list())
    expect(listed()).toEqual(['Title of h-1'])
  })

  it('can last for an hour, counted from the click', async () => {
    const app = await renderApp({ hash: VIEW, handlers: { ...backend([issue('h-1')]), ...changing() } })
    await click(find('button', 'Put off until…'))
    const before = Date.now()
    await click(find('button', /^In 1 hour/))
    const [{ change }] = asked(app, 'change_issues') as unknown as Asked[]
    const until = change.kind === 'put_off' ? Date.parse(change.until ?? '') : NaN
    expect(until).toBeGreaterThanOrEqual(before + 3_600_000)
    expect(until).toBeLessThanOrEqual(Date.now() + 3_600_000)
  })
})

describe('work that is overdue', () => {
  const LATE = issue('h-1', { kind: 'overdue', status: 'in_progress', due_at: '2026-12-01T00:00:00Z' })

  it('gets a new due date, checked against the one that was shown', async () => {
    let isMoved = false
    const app = await renderApp({
      hash: VIEW, handlers: { ...changing({ onChange: () => { isMoved = true } }), get_needs_you: () => needs(isMoved ? [] : [LATE]) },
    })
    expect(document.querySelector('article')!.textContent).toMatch(/overdue/)
    await click(find('button', 'New due date…'))
    await click(find('button', /^Tomorrow/))
    expect(asked(app, 'change_issues')).toMatchObject([
      { issues: [{ id: 'h-1', value: LATE.due_at }], change: { kind: 'edit', field: 'due', value: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) } },
    ])
    expect(listed()).toEqual([])
  })
})

describe('work whose time has come', () => {
  const DUE = issue('h-1', { kind: 'due', status: 'open' })

  it('can be taken up after bd has opened it, which leaves nothing to write', async () => {
    let isTakenUp = false
    const app = await renderApp({
      hash: VIEW,
      handlers: {
        get_needs_you: () => needs(isTakenUp ? [] : [DUE]),
        change_issues: () => { isTakenUp = true; return [{ id: 'h-1', outcome: { kind: 'unchanged' } }] },
      },
    })
    await click(find('button', 'Take it up again'))
    expect(asked(app, 'change_issues')).toMatchObject([{ issues: [{ id: 'h-1', status: 'open' }], change: { kind: 'status', status: 'open' } }])
    expect(listed()).toEqual([])
    expect(text()).toContain('h-1 is taken up again.')
  })

  it('stays when it could not be taken up', async () => {
    for (const [outcome, message] of [
      [{ kind: 'failed', error: 'database is locked', refusal: null }, 'database is locked'],
      [{ kind: 'conflict', now: null }, 'changed in the meantime'],
    ] as const) {
      await renderApp({ hash: VIEW, handlers: { ...backend([DUE]), ...refusing(outcome) } })
      await click(find('button', 'Take it up again'))
      expect(listed()).toEqual(['Title of h-1'])
      expect(document.querySelector('article')!.textContent).toContain(message)
      await closeApp()
    }
  })
})

describe('replies', () => {
  const REPLY: ReplyItem = {
    id: HARBOR.tasks[0].id, title: HARBOR.tasks[0].title, issue_type: 'task', status: 'open', priority: 2,
    author: 'Mira', text: 'It works now.', at: '2026-12-02T00:00:00Z', your_text: 'Does it work?',
  }
  it('can be marked as read, which can be undone and writes nothing', async () => {
    const app = await renderApp({ hash: VIEW, handlers: { list_replies: () => ({ items: [REPLY], unchecked: 0 }) } })
    expect(list().textContent).toContain('Mira replied to you')
    await click(find('button', 'Mark as read'))
    expect(listed()).toEqual([])
    await click(find('button', 'Undo'))
    expect(listed()).toEqual([REPLY.title])
    expect(app.calls.some(call => /send_comment|change_issues/.test(call.command))).toBe(false)
  })
})

describe('an issue with several reasons', () => {
  const REPLY: ReplyItem = {
    id: 'h-1', title: 'Title of h-1', issue_type: 'task', status: 'open', priority: 2,
    author: 'Mira', text: 'It works now.', at: '2026-12-02T00:00:00Z', your_text: 'Does it work?',
  }
  const replies = { list_replies: () => ({ items: [REPLY], unchecked: 0 }) }

  it('is still listed as stuck after its reply was read', async () => {
    await renderApp({ hash: VIEW, handlers: backend([issue('h-1', { kind: 'blocked', status: 'blocked' })], replies) })
    expect(list().textContent).toContain('Mira replied to you')
    await click(find('button', 'Mark as read'))
    expect(list().textContent).toContain('Marked as blocked')
  })

  it('does not come back for an old reply after it was put off', async () => {
    let isPutOff = false
    await renderApp({
      hash: VIEW,
      handlers: {
        ...backend([issue('h-1')], replies),
        ...changing({ onChange: () => { isPutOff = true } }),
        get_needs_you: () => needs(isPutOff ? [] : [issue('h-1')]),
      },
    })
    await click(find('button', 'Put off until…'))
    await click(find('button', /^Tomorrow/))
    expect(listed()).toEqual([])
  })
})

describe('Gas City', () => {
  const CITY = cityFixture.get_city_overview.info.city_path
  const session = cityFixture.list_city_agents.agents.flatMap(agent => agent.session ? [agent.session] : [])[0]
  const QUESTION: SessionQuestion = { request_id: 'r-1', kind: 'approval', tool: 'Bash', command: 'make plan', description: null, prompt: 'Bash: make plan', is_complete: true }
  const cityNeeds: CityNeeds = {
    info: { ...cityFixture.get_city_overview.info, state: 'running', partial: false, problems: [] } as CityNeeds['info'],
    questions: [{ ...session, id: 's-1', title: 'Reviewer', rig: 'harbor', waiting_for: 'approval' } as CityNeeds['questions'][number]],
    mail: [], failed: [], stuck: [], truncated: false,
  }
  const handlers = (more: Handlers = {}): Handlers => ({
    get_gas_city_context: () => ({ matches: [{ city_path: CITY, city_name: 'port', rig_name: 'harbor' }], problems: [] }),
    get_city_needs: () => cityNeeds,
    get_session_question: () => QUESTION,
    ...more,
  })

  it('shows the exact command, and sends one answer for that request without an undo', async () => {
    const app = await renderApp({ hash: VIEW, handlers: handlers({ answer_city_session: () => 'sent' }) })
    expect(document.querySelector('article pre')?.textContent).toBe('make plan')
    await click(find('button', 'Allow once'))
    expect(asked(app, 'answer_city_session')).toEqual([{ cityPath: CITY, sessionId: 's-1', shown: QUESTION, allow: true }])
    expect(listed()).toEqual([])
    expect(text()).not.toContain('Undo')
  })

  it('never swaps the command under the pointer', async () => {
    let now = QUESTION
    const app = await renderApp({ hash: VIEW, handlers: handlers({ get_session_question: () => now, answer_city_session: () => 'not_waiting' }) })
    // The same ID, as gc gives it to two long commands with the same start.
    now = { ...QUESTION, command: 'make plan && rm -r plans' }
    await click(find('button', 'Do not allow'))
    expect(document.querySelector('article pre')).toBeNull()
    expect(() => find('button', 'Allow once')).toThrow()
    await click(find('button', 'Show the new request'))
    expect(document.querySelector('article pre')?.textContent).toBe('make plan && rm -r plans')
    await click(find('button', 'Allow once'))
    expect(asked(app, 'answer_city_session')[1]).toMatchObject({ shown: now, allow: true })
  })

  it('offers no answer while the request cannot be read again', async () => {
    let fails = false
    await renderApp({
      hash: VIEW,
      handlers: handlers({ get_session_question: () => { if (fails) throw 'no answer'; return QUESTION }, answer_city_session: () => 'not_waiting' }),
    })
    fails = true
    await click(find('button', 'Do not allow'))
    expect(text()).toContain('The question could not be read')
    expect(() => find('button', 'Allow once')).toThrow()
  })

  it('shows characters that hide or reorder a part of the command', async () => {
    const command = 'echo safe\u202e\u200d\u00a0\u{e0041} # ok'
    await renderApp({ hash: VIEW, handlers: handlers({ get_session_question: () => ({ ...QUESTION, command, description: 'a\u2066b' }) }) })
    expect(document.querySelector('article pre')?.textContent).toBe('echo safe⟨U+202E⟩⟨U+200D⟩⟨U+00A0⟩⟨U+E0041⟩ # ok')
    expect(document.querySelector('article')?.textContent).toContain('a⟨U+2066⟩b')
  })

  it('lets nobody allow a request that is known only in part', async () => {
    await renderApp({ hash: VIEW, handlers: handlers({ get_session_question: () => ({ ...QUESTION, is_complete: false }) }) })
    expect(() => find('button', 'Allow once')).toThrow()
    expect(find('button', 'Do not allow')).toBeTruthy()
    expect(text()).toContain('can read only a part of this request')
  })

  it('sends nothing when the agent already went on', async () => {
    await renderApp({ hash: VIEW, handlers: handlers({ answer_city_session: () => 'not_waiting' }) })
    await click(find('button', 'Do not allow'))
    expect(text()).toContain('does not wait for this any more, so nothing was sent')
  })

  it('points to the session for a question it cannot answer', async () => {
    await renderApp({ hash: VIEW, handlers: handlers({ get_session_question: () => ({ ...QUESTION, kind: 'text' }) }) })
    expect(document.querySelector('article')?.textContent).toContain('can only be answered in the session itself')
    expect(() => find('button', 'Allow once')).toThrow()
    expect(document.querySelector('article')?.textContent).toContain('session attach s-1')
  })

  const blocked = (id: string, minute: number) => ({ id, rig: null, from: 'harbor/codex', subject: 'BLOCKED: Cannot commit', body: `Text of ${id}`, at: `2026-12-23T07:${minute}:00Z` })
  const mailbox = () => {
    const unread = new Map([blocked('m-3', 30), blocked('m-2', 20), blocked('m-1', 10)].map(message => [message.id, message]))
    const all = new Map(unread)
    return handlers({
      get_city_needs: () => ({ ...cityNeeds, questions: [], mail: [...unread.values()] }),
      mark_city_mail: ({ mailId, read }) => { if (read) unread.delete(String(mailId)); else unread.set(String(mailId), all.get(String(mailId))!); return null },
      reply_to_city_mail: ({ mailId }) => { unread.delete(String(mailId)); return true },
    })
  }

  it('lists the same mail once, with every text, and marks all of them as read', async () => {
    const app = await renderApp({ hash: VIEW, handlers: mailbox() })
    expect(listed()).toEqual(['BLOCKED: Cannot commit'])
    for (const id of ['m-3', 'm-2', 'm-1']) expect(document.querySelector('article')?.textContent).toContain(`Text of ${id}`)
    await click(find('button', 'Mark all 3 as read'))
    expect(asked(app, 'mark_city_mail').map(({ mailId, read }) => [mailId, read])).toEqual([['m-3', true], ['m-2', true], ['m-1', true]])
    expect(listed()).toEqual([])
    await click(find('button', 'Undo'))
    expect(asked(app, 'mark_city_mail').slice(3).map(({ mailId, read }) => [mailId, read])).toEqual([['m-3', false], ['m-2', false], ['m-1', false]])
    expect(listed()).toEqual(['BLOCKED: Cannot commit'])
  })

  it('replies once, to the newest of them', async () => {
    const app = await renderApp({ hash: VIEW, handlers: mailbox() })
    await typeText(box(), 'Commits are allowed now')
    await click(find('button', 'Send reply'))
    expect(asked(app, 'reply_to_city_mail').map(({ mailId }) => mailId)).toEqual(['m-3'])
    expect(asked(app, 'mark_city_mail').map(({ mailId }) => mailId)).toEqual(['m-2', 'm-1'])
    expect(listed()).toEqual([])
  })

  const attention: CityNeeds['stuck'][number] = {
    kind: 'worker', title: 'h-7 is not picked up', detail: 'It was given to harbor/codex, which stopped 6 times in 15 minutes without claiming it.', at: '2026-12-23T07:00:00Z',
    target: 's-9', bead: { id: 'h-7', title: 'Print the plan', status: 'open', issue_type: 'task', rig: 'harbor', project_path: PROJECT },
    worker: { problem: 'replaced', agent: 'harbor/codex', stops: 6, waiting: 0, provider: 'Codex CLI', is_codex: true, model: 'gpt-5.5', sandboxed: true, evidence: ['task_unreadable'] },
  }

  it('says why a worker may not start on its task, and what to do', async () => {
    await renderApp({ hash: VIEW, handlers: handlers({ get_city_needs: () => ({ ...cityNeeds, questions: [], stuck: [attention] }) }) })
    expect(listed()).toEqual(['h-7 is not picked up'])
    const causes = [...document.querySelectorAll('article ol > li')].map(el => el.firstElementChild?.textContent)
    expect(causes).toEqual(['The worker cannot read its tasks · found in the data', 'Its account cannot use the model · possible', 'It asks something in its terminal · possible'])
    const detail = document.querySelector('article')?.textContent
    expect(detail).toContain('prefix_rule(pattern=["bd"], decision="allow")')
    expect(detail).toContain('session attach s-9')
  })

  it('keeps commands behind a click for managers', async () => {
    await renderApp({ hash: VIEW, modules: { preset: 'pm', role: 'manager', enableGitCodeViews: false }, handlers: handlers({ get_city_needs: () => ({ ...cityNeeds, questions: [], stuck: [attention] }) }) })
    const visible = document.querySelector('article')!.cloneNode(true) as HTMLElement
    visible.querySelectorAll('details').forEach(el => el.remove())
    expect(visible.textContent).toContain('A developer has to give it access to the task list.')
    expect(visible.textContent).not.toMatch(/prefix_rule|gc --city/)
  })

  it('is not asked when the module is off', async () => {
    const app = await renderApp({
      hash: VIEW, handlers: handlers(), modules: { enableGasCity: false, enableOpenSpec: false, enableGitCodeViews: false },
    })
    const commands = app.calls.map(call => call.command)
    expect(commands.filter(command => /city|change_summaries|orphans/.test(command))).toEqual([])
    expect(commands).toContain('get_needs_you')
  })
})

describe('in PM Mode', () => {
  const PM = { preset: 'pm', role: 'manager', enableGitCodeViews: false } as const
  const plan = {
    info: { name: 'berths', slug: 'berths', is_archived: false, has_proposal: true, has_design: true, has_tasks: true, task_files: ['tasks.md'], last_modified: null, specs: [] },
    tasks: { state: 'counted', done: 2, total: 2 }, beads: { state: 'not_imported' },
  }

  it('explains every item without words from Git, and does not search commits', async () => {
    const kinds = ['quiet', 'blocked', 'due', 'overdue', 'finished'] as const
    const status = { quiet: 'in_progress', blocked: 'blocked', due: 'deferred', overdue: 'open', finished: 'open' }
    const app = await renderApp({
      hash: VIEW, modules: PM,
      handlers: {
        ...backend([DECISION, ...kinds.map(kind => issue(`h-${kind}`, { kind, status: status[kind], finished_children: 2 }))]),
        list_change_summaries: () => ({ changes: [plan], beads_error: null }),
        bd_orphans: () => '[{"issue_id":"h-9","title":"From a commit","status":"open"}]',
      },
    })
    const rows = [...list().querySelectorAll<HTMLElement>('[data-need]')]
    expect(rows).toHaveLength(7)
    for (const { dataset } of rows) {
      await click(find(`[data-need="${dataset.need}"]`, /./))
      const view = document.querySelector('[data-tour="needs-you"]')!.textContent!
      expect(view, dataset.need).not.toMatch(/gitnexus|\bgit\b|worktree|pull request|branch|\bdiff\b|commit|archiv/i)
    }
    expect(asked(app, 'bd_orphans')).toEqual([])
  })
})

describe('commits that name finished work', () => {
  const failing = (message: string) => renderApp({ hash: VIEW, handlers: backend([issue('h-1')], { bd_orphans: () => { throw message } }) })

  it('are reported when they could not be searched', async () => {
    await failing('bd command failed: database is locked')
    expect(text()).toContain('could not be loaded')
  })

  it('are left out where the shared Beads server has no such check', async () => {
    await failing('bd command failed: {"error": "listIssues: a raw SearchIssues call matching neither expressible shape refuses"}')
    expect(listed()).toEqual(['Title of h-1'])
    expect(text()).not.toContain('could not be loaded')
  })
})

describe('a city that cannot be read', () => {
  it('is reported next to the other items', async () => {
    await renderApp({ hash: VIEW, handlers: backend([issue('h-1')], { get_gas_city_context: () => { throw 'cities.toml is damaged' } }) })
    expect(listed()).toEqual(['Title of h-1'])
    expect(text()).toContain('Gas City could not be loaded.')
  })
})

describe('moving through the list', () => {
  it('goes on with the keys and the buttons, and has one Tab stop', async () => {
    await renderApp({ hash: VIEW, handlers: backend([issue('h-1'), issue('h-2'), issue('h-3')]) })
    await focus(find('[data-need]', /h-1/))
    await press({ key: 'ArrowDown', code: 'ArrowDown' })
    await settle(20)
    expect(heading()).toBe('Title of h-2')
    expect(document.activeElement?.getAttribute('aria-current')).toBe('true')
    await press({ key: 'j', code: 'KeyJ' })
    expect(heading()).toBe('Title of h-3')
    await press({ key: 'k', code: 'KeyK' })
    expect(heading()).toBe('Title of h-2')
    await click(find('button', 'Next item'))
    expect(heading()).toBe('Title of h-3')
    expect(find('button', 'Next item').hasAttribute('disabled')).toBe(true)
    expect(list().querySelectorAll('[data-need][tabindex="0"]').length).toBe(1)
  })

  it('does not move while an answer is typed', async () => {
    await renderApp({ hash: VIEW, handlers: backend([issue('h-1'), issue('h-2')]) })
    await focus(box())
    await press({ key: 'j', code: 'KeyJ' })
    await press({ key: 'ArrowDown', code: 'ArrowDown' })
    expect(heading()).toBe('Title of h-1')
  })

  it('marks what is new since the last visit', async () => {
    const items = [issue('h-1'), issue('h-2')]
    await renderApp({ hash: VIEW, handlers: { get_needs_you: () => needs([...items]) } })
    // Without an earlier visit everything would be new, which says nothing.
    expect(list().textContent).not.toContain('New')
    await click(find('nav[aria-label="Main views"] button', 'Activity'))
    items.push(issue('h-3'), issue('h-4'))
    await press({ key: 'k', code: 'KeyK', ctrlKey: true })
    await settle(20)
    await click(find('[role=dialog] button', /^Refresh/))
    await click(navEntry())
    const marked = [...list().querySelectorAll('[data-need]')].filter(el => el.textContent?.includes('New')).map(el => el.getAttribute('data-need'))
    expect(marked.length).toBe(2)
    await click(find('[data-need]', /h-3/))
    expect(find('[data-need]', /h-3/).textContent).not.toContain('New')
  })
})
