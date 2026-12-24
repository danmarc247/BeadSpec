import type { SessionTurn } from '../bindings'
import { hoursAgo } from './data'

type Line = [minutes: number, role: 'user' | 'assistant', text: string]
const turn = ([minutes, role, text]: Line): SessionTurn => ({ role, text, at: hoursAgo(minutes / 60) })

const START = `You are a coder in the city port-city. Take one bead at a time with \`gc hook\`, work on it in your own worktree, and close it when the tests pass.

Rules
- Write the test first.
- Keep each commit small, and name the bead in it.
- Do not push. The reviewer reads your change and merges it.
- When you cannot go on, write to human with \`gc mail send\` and say what you need.
- Do not start servers that keep running after your turn.

How to work
1. Read the bead with \`bd show\`, and everything it links to.
2. Look for the code that is there already before you write new code.
3. Write a test that fails, make it pass, and run the whole suite once.
4. Commit, add a note to the bead that says what you did and how you checked it, and close it.

The project keeps its rules in AGENTS.md. Read them now. If a rule there contradicts one of these, the one in the project wins, because the people who work on it wrote it for a reason. When your bead is done, take the next one. When there is none, stop, and Gas City starts you again as soon as there is work.`

const TALKS: Record<string, Line[]> = {
  'harbor/coder-1': [
    [41, 'user', START],
    [40, 'assistant', 'I take harbor-t1a, "Show the berth number in the reservation email".'],
    [38, 'assistant', 'The email is built in src/mail/reservation.ts. The berth is loaded already, but the template does not use it.'],
    [36, 'user', 'The berth number goes in the subject line. Leave the layout as it is.'],
    [35, 'assistant', 'Understood: subject line only, no change to the layout.'],
    [9, 'assistant', 'The new test failed first and passes now. Reservations without a berth keep the old subject.'],
    [1, 'assistant', 'Running the whole test suite before I commit.'],
  ],
  'harbor/coder-2': [[34, 'user', START]],
  mayor: [
    [190, 'user', 'Plan the week: berth reservations first, then the importer.'],
    [188, 'assistant', 'I ordered the open beads. The migration comes first, because four others wait for it.'],
    [18, 'assistant', 'I need a decision about text messages, so I sent you a mail. The rest of the plan does not depend on it.'],
  ],
}

const SCREENS: Record<string, string> = {
  'harbor/coder-1': `● Running the whole test suite before I commit.

● Bash(npm test)
  ⎿  ✓ tests/berth.test.ts (14 tests) 210ms
     ✓ tests/mail/reservation.test.ts (9 tests) 85ms
     ✓ tests/import/tides.test.ts (22 tests) 340ms
     … 31 more files

✻ Working… (48s · esc to interrupt)

──────────────────────────────────────────────
❯
──────────────────────────────────────────────
  bypass permissions on · harbor-t1a`,
}

/** What was said before the newest page. */
const EARLIER: Record<string, Line[]> = {
  mayor: [
    [2_880, 'user', 'Which project should the city start with?'],
    [2_878, 'assistant', 'The harbor. Its reservations block two other projects.'],
  ],
}

/** The conversations of the invented agents. They answer a message on the second look after it. */
export function createSessions() {
  const talks = new Map<string, SessionTurn[]>()
  const pending = new Map<string, number>()
  const of = (agent: string) => {
    const known = talks.get(agent)
    if (known) return known
    const turns = (TALKS[agent] ?? [[60, 'user', START], [59, 'assistant', 'No work is waiting for me. I stop here.']] satisfies Line[])
      .map(turn)
    talks.set(agent, turns)
    return turns
  }
  const say = (agent: string, role: SessionTurn['role'], text: string) => { of(agent).push({ role, text, at: new Date().toISOString() }) }
  return {
    screen: (agent: string) => SCREENS[agent] ?? '● No work is waiting for me. I stop here.\n\n❯',
    look: (agent: string, pages: number) => {
      const looks = pending.get(agent)
      if (looks === 0) {
        pending.delete(agent)
        say(agent, 'assistant', 'Understood. I take this into account.')
      } else if (looks !== undefined) pending.set(agent, looks - 1)
      const earlier = (EARLIER[agent] ?? []).map(turn)
      const isAll = pages > 1 || earlier.length === 0
      return { turns: [...isAll ? earlier : [], ...of(agent)], truncated: !isAll }
    },
    write: (agent: string, text: string) => {
      say(agent, 'user', text)
      pending.set(agent, 1)
    },
  }
}
